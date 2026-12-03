import { and, eq, inArray, isNotNull, isNull, lte, or, sql } from "drizzle-orm";

import type { ChatRequestPolicy } from "@/shared/chat";
import { DEFAULT_LIVE_PROFILE_SETTINGS, EMPTY_LIVE_LOCATION, hasVisibleLiveProfile, type LiveProfileInfo, type LiveProfileSettings, type ProfileObservation } from "@/shared/live-profile";
import { effectiveRequestPolicy } from "../chat/request-policy";
import { isPublicUserId } from "@/shared/user-public-id";
import { isShortId } from "../auth/short-id";
import type { IpCountryLookup } from "../location/ip-country";
import { makeLiveProfile, profileObservationInput, publicLiveProfile } from "../location/live-profile";
import { StorageUnavailableError } from "../storage/errors";

import type { Db } from "../db/client";
import { chatPreferences, type ContentObservationKind, profileObservations, profiles, user, userAvatars, userPublicIds, storageJournalProgress } from "../db/schema";

/** 自己的资料：昵称在 user 表，简介和引导页状态在 profiles 表（没有这一行时按默认值）。 */
export type MyProfile = {
  name: string; bio: string; onboardedAt: Date | null; image: string | null; avatarRevision: number;
  liveProfile: LiveProfileSettings;
};

type LiveProfileRow = {
  liveCountry: boolean | null;
  liveOs: boolean | null;
  liveBrowser: boolean | null;
  liveLocationPrecision: LiveProfileSettings["precision"] | null;
  liveProfileRevision: number | null;
};

export const liveProfileColumns = {
  liveCountry: profiles.liveCountry,
  liveOs: profiles.liveOs,
  liveBrowser: profiles.liveBrowser,
  liveLocationPrecision: profiles.liveLocationPrecision,
  liveProfileRevision: profiles.liveProfileRevision,
};

export function liveProfileSettings(row: LiveProfileRow | undefined): LiveProfileSettings {
  return {
    country: row?.liveCountry ?? DEFAULT_LIVE_PROFILE_SETTINGS.country,
    os: row?.liveOs ?? DEFAULT_LIVE_PROFILE_SETTINGS.os,
    browser: row?.liveBrowser ?? DEFAULT_LIVE_PROFILE_SETTINGS.browser,
    precision: row?.liveLocationPrecision ?? DEFAULT_LIVE_PROFILE_SETTINGS.precision,
  };
}

export async function getLiveProfilePreferences(db: Db, id: string) {
  const [row] = await db.select(liveProfileColumns).from(user)
    .leftJoin(profiles, eq(profiles.userId, user.id))
    .where(and(eq(user.id, id), eq(user.status, "active")));
  return row ? { settings: liveProfileSettings(row), revision: row.liveProfileRevision ?? 0 } : null;
}

const observationValues = {
  countryCode: profileObservations.countryCode, region: profileObservations.region, city: profileObservations.city,
  os: profileObservations.os, browser: profileObservations.browser,
};

export type PendingProfileObservation = { observation: LiveProfileInfo; observedAt: Date; revision: number };

export async function prepareProfileObservation(
  services: { db: Db; ipCountryLookup?: IpCountryLookup },
  id: string,
  sources: { ip?: string | null; userAgent?: string; gpsCountryCode?: string },
): Promise<PendingProfileObservation | null> {
  const observedAt = new Date();
  const prefs = await getLiveProfilePreferences(services.db, id);
  if (!prefs || !hasVisibleLiveProfile(prefs.settings)) return null;

  let location = EMPTY_LIVE_LOCATION;
  if (prefs.settings.country) {
    const gps = profileObservationInput.safeParse({ gpsCountryCode: sources.gpsCountryCode });
    if (gps.success && gps.data.gpsCountryCode) location = { ...EMPTY_LIVE_LOCATION, countryCode: gps.data.gpsCountryCode };
    else if (sources.ip) location = await services.ipCountryLookup?.(sources.ip) ?? EMPTY_LIVE_LOCATION;
  }
  const observation = makeLiveProfile(location, sources.userAgent, prefs.settings);
  return observation ? { observation, observedAt, revision: prefs.revision } : null;
}

type ObservationTransaction = Parameters<Parameters<Db["transaction"]>[0]>[0];

async function allowedObservation(
  tx: ObservationTransaction, id: string, pending: PendingProfileObservation,
): Promise<LiveProfileInfo | null> {
  // Settings saves acquire this same row lock before scrubbing, which blocks an old consent
  // snapshot from being stored after a revocation or precision change.
  const [row] = await tx.select(liveProfileColumns).from(profiles)
    .innerJoin(user, eq(user.id, profiles.userId))
    .where(and(eq(profiles.userId, id), eq(user.status, "active")))
    .for("update", { of: profiles });
  return row && row.liveProfileRevision === pending.revision
    ? publicLiveProfile(pending.observation, liveProfileSettings(row)) : null;
}

export async function saveProfileObservation(db: Db, id: string, pending: PendingProfileObservation | null): Promise<void> {
  if (!pending) return;
  await db.transaction(async (tx) => {
    const current = await allowedObservation(tx, id, pending);
    if (!current) return;
    const { observedAt } = pending;
    await tx.insert(profileObservations).values({ kind: "profile", subjectId: id, userId: id, ...current, observedAt })
      .onConflictDoUpdate({
        target: [profileObservations.kind, profileObservations.subjectId],
        set: { ...current, observedAt },
        setWhere: lte(profileObservations.observedAt, observedAt),
      });
  });
}

export async function insertContentObservation(
  tx: ObservationTransaction, kind: ContentObservationKind, subjectId: string, userId: string, pending: PendingProfileObservation | null,
): Promise<void> {
  if (!pending) return;
  const current = await allowedObservation(tx, userId, pending);
  if (!current) return;
  await tx.insert(profileObservations).values({ kind, subjectId, userId, ...current, observedAt: pending.observedAt })
    .onConflictDoNothing({ target: [profileObservations.kind, profileObservations.subjectId] });
}

export async function getContentObservations(db: Pick<Db, "select">, kind: ContentObservationKind, subjectIds: readonly string[]) {
  const result = new Map<string, ProfileObservation>();
  if (subjectIds.length === 0) return result;
  const rows = await db.select({
    subjectId: profileObservations.subjectId,
    observedAt: profileObservations.observedAt,
    ...observationValues,
    ...liveProfileColumns,
  }).from(profileObservations)
    .innerJoin(profiles, eq(profileObservations.userId, profiles.userId))
    .innerJoin(user, eq(user.id, profiles.userId))
    .where(and(eq(profileObservations.kind, kind), inArray(profileObservations.subjectId, subjectIds), eq(user.status, "active")));

  for (const row of rows) {
    const visible = publicLiveProfile(row, liveProfileSettings(row));
    if (visible) result.set(row.subjectId, { ...visible, observedAt: row.observedAt.toISOString() });
  }
  return result;
}

async function scrubProfileObservations(tx: ObservationTransaction, id: string, prefs: LiveProfileSettings) {
  const owner = eq(profileObservations.userId, id);
  if (!hasVisibleLiveProfile(prefs)) {
    await tx.delete(profileObservations).where(owner);
    return;
  }

  const cleared: Partial<LiveProfileInfo> = {
    ...(!prefs.country ? { countryCode: null } : {}),
    ...(!prefs.country || prefs.precision === "country" ? { region: null } : {}),
    ...(!prefs.country || prefs.precision !== "city" ? { city: null } : {}),
    ...(!prefs.os ? { os: null } : {}),
    ...(!prefs.browser ? { browser: null } : {}),
  };
  const fields = (Object.keys(cleared) as (keyof LiveProfileInfo)[]).map(key => observationValues[key]);
  if (!fields.length) return;

  await tx.update(profileObservations).set(cleared).where(and(owner, or(...fields.map(field => isNotNull(field)))));
  await tx.delete(profileObservations).where(and(owner, ...Object.values(observationValues).map(field => isNull(field))));
}

export async function getMyProfile(db: Db, userId: string): Promise<MyProfile | null> {
  const [row] = await db
    .select({
      name: user.name, image: user.image, avatarRevision: userAvatars.revision,
      bio: profiles.bio, onboardedAt: profiles.onboardedAt,
      ...liveProfileColumns,
    })
    .from(user)
    .leftJoin(profiles, eq(profiles.userId, user.id))
    .leftJoin(userAvatars, eq(userAvatars.userId, user.id))
    .where(eq(user.id, userId));
  return row ? {
    name: row.name, image: row.image, avatarRevision: row.avatarRevision ?? 0,
    bio: row.bio ?? "", onboardedAt: row.onboardedAt ?? null,
    liveProfile: liveProfileSettings(row),
  } : null;
}

/** 已经规整、校验过的改动（见 api/me.ts）：没给的字段不动。 */
export type ProfileUpdate = { name?: string; bio?: string; onboarded?: true; liveProfile?: Partial<LiveProfileSettings> };

export async function updateMyProfile(db: Db, userId: string, update: ProfileUpdate): Promise<void> {
  await db.transaction(async (tx) => {
    // 昵称直接改 user 行：没有 cookie cache 和 secondaryStorage，Better Auth 每次读会话都重新读 user 行，
    // 下一个请求就是新昵称。别在这里碰 email（Better Auth 的 user.update.before 管不到直接写库）。
    if (update.name !== undefined) {
      await tx.update(user).set({ name: update.name }).where(eq(user.id, userId));
    }
    const live = update.liveProfile;
    if (update.bio === undefined && !update.onboarded && !live) {
      return;
    }
    const now = new Date();
    // 第一次写入时建行；已经有行就只改给了的字段。引导页的时间只记第一次。
    const [changed] = await tx
      .insert(profiles)
      .values({
        userId, bio: update.bio ?? "", onboardedAt: update.onboarded ? now : null,
        liveCountry: live?.country, liveOs: live?.os, liveBrowser: live?.browser, liveLocationPrecision: live?.precision,
        ...(live ? { liveProfileRevision: 1 } : {}),
      })
      .onConflictDoUpdate({
        target: profiles.userId,
        set: {
          ...(update.bio !== undefined ? { bio: update.bio } : {}),
          ...(live ? {
            liveCountry: live.country, liveOs: live.os, liveBrowser: live.browser, liveLocationPrecision: live.precision,
            // A new version invalidates observations that were still being captured under the previous consent.
            liveProfileRevision: sql`${profiles.liveProfileRevision} + 1`,
          } : {}),
          ...(update.onboarded ? { onboardedAt: sql`coalesce(${profiles.onboardedAt}, ${now})` } : {}),
          updatedAt: now,
        },
      })
      .returning(liveProfileColumns);

    if (live) await scrubProfileObservations(tx, userId, liveProfileSettings(changed));
  });
}

/**
 * 个人主页（spec 第 10.5 节）的公开资料。正在注销的用户只给出 id 和状态：主页显示"该用户正在注销"，
 * 昵称、简介在冷静期里就不再公开。
 */
export type PublicProfile =
  | { id: string; publicId: string; status: "active"; name: string; image: string | null; bio: string; createdAt: Date; chatRequestPolicy: ChatRequestPolicy; hasLiveProfile: boolean }
  | { id: string; publicId: string; status: "pending_deletion" };

function profileIdentity(id: string) {
  return or(
    isShortId(id) ? eq(user.id, id) : undefined,
    isPublicUserId(id) ? eq(userPublicIds.publicId, BigInt(id)) : undefined,
  );
}

function checkProfileIdentityDurability(row: { journalSequence: number; exportedSequence: number | null } | undefined) {
  // No numeric URL is served before its reservation is durable outside the database.
  if (row && row.journalSequence > (row.exportedSequence ?? 0)) throw new StorageUnavailableError();
}

async function getPublicProfileRow(db: Db, id: string) {
  const identity = profileIdentity(id);
  if (!identity) return null;
  const [row] = await db
    .select({
      id: user.id,
      publicId: userPublicIds.publicId,
      journalSequence: userPublicIds.journalSequence,
      exportedSequence: storageJournalProgress.exportedSequence,
      status: user.status,
      name: user.name,
      image: user.image,
      createdAt: user.createdAt,
      bio: profiles.bio,
      ...liveProfileColumns,
      chatRequestPolicy: effectiveRequestPolicy,
    })
    .from(user)
    .leftJoin(profiles, eq(profiles.userId, user.id))
    .leftJoin(chatPreferences, eq(chatPreferences.userId, user.id))
    .innerJoin(userPublicIds, eq(userPublicIds.userId, user.id))
    .leftJoin(storageJournalProgress, eq(storageJournalProgress.id, "global"))
    .where(identity);
  checkProfileIdentityDurability(row);
  return row ?? null;
}

export async function getPublicProfileObservation(db: Db, id: string) {
  const identity = profileIdentity(id);
  if (!identity) return null;
  const [row] = await db
    .select({
      journalSequence: userPublicIds.journalSequence,
      exportedSequence: storageJournalProgress.exportedSequence,
      status: user.status,
      observedAt: profileObservations.observedAt,
      ...observationValues,
      ...liveProfileColumns,
    })
    .from(user)
    .leftJoin(profiles, eq(profiles.userId, user.id))
    .leftJoin(profileObservations, and(
      eq(profileObservations.kind, "profile"), eq(profileObservations.subjectId, profiles.userId),
      eq(profileObservations.userId, profiles.userId),
    ))
    .innerJoin(userPublicIds, eq(userPublicIds.userId, user.id))
    .leftJoin(storageJournalProgress, eq(storageJournalProgress.id, "global"))
    .where(identity);
  checkProfileIdentityDurability(row);
  if (!row) return null;
  if (row.status !== "active" || !row.observedAt) return { observation: null };

  const data = publicLiveProfile(row, liveProfileSettings(row));
  return { observation: data ? { ...data, observedAt: row.observedAt.toISOString() } : null };
}

export async function getPublicProfile(db: Db, id: string): Promise<PublicProfile | null> {
  const row = await getPublicProfileRow(db, id);
  if (!row) return null;
  if (row.status === "pending_deletion") {
    return { id: row.id, publicId: row.publicId.toString(), status: "pending_deletion" };
  }
  return {
    id: row.id, publicId: row.publicId.toString(), status: "active", name: row.name, image: row.image,
    bio: row.bio ?? "", createdAt: row.createdAt, chatRequestPolicy: row.chatRequestPolicy,
    hasLiveProfile: hasVisibleLiveProfile(liveProfileSettings(row)),
  };
}
