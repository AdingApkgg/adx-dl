import { and, eq, or, sql } from "drizzle-orm";

import type { ChatRequestPolicy } from "@/shared/chat";
import { DEFAULT_LIVE_PROFILE_SETTINGS, hasVisibleLiveProfile, type LiveProfileSettings } from "@/shared/live-profile";
import { effectiveRequestPolicy } from "../chat/request-policy";
import { isPublicUserId } from "@/shared/user-public-id";
import { isShortId } from "../auth/short-id";
import { StorageUnavailableError } from "../storage/errors";

import type { Db } from "../db/client";
import { chatPreferences, profiles, user, userAvatars, userPublicIds, storageJournalProgress } from "../db/schema";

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
    await tx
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
            // A new version makes all previous Redis entries inaccessible even after re-enabling sharing.
            liveProfileRevision: sql`${profiles.liveProfileRevision} + 1`,
          } : {}),
          ...(update.onboarded ? { onboardedAt: sql`coalesce(${profiles.onboardedAt}, ${now})` } : {}),
          updatedAt: now,
        },
      });
  });
}

/**
 * 个人主页（spec 第 10.5 节）的公开资料。正在注销的用户只给出 id 和状态：主页显示"该用户正在注销"，
 * 昵称、简介在冷静期里就不再公开。
 */
export type PublicProfile =
  | { id: string; publicId: string; status: "active"; name: string; image: string | null; bio: string; createdAt: Date; chatRequestPolicy: ChatRequestPolicy; hasLiveProfile: boolean }
  | { id: string; publicId: string; status: "pending_deletion" };

async function getPublicProfileRow(db: Db, id: string) {
  const identity = or(
    isShortId(id) ? eq(user.id, id) : undefined,
    isPublicUserId(id) ? eq(userPublicIds.publicId, BigInt(id)) : undefined,
  );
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
  // No numeric URL is served before its reservation is durable outside the database.
  if (row && row.journalSequence > (row.exportedSequence ?? 0)) throw new StorageUnavailableError();
  return row ?? null;
}

export async function getPublicLiveProfileTarget(db: Db, id: string) {
  const row = await getPublicProfileRow(db, id);
  if (!row) return null;
  return {
    id: row.id,
    prefs: row.status === "active" ? { settings: liveProfileSettings(row), revision: row.liveProfileRevision ?? 0 } : null,
  };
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
