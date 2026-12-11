import { and, asc, desc, eq, sql } from "drizzle-orm";
import { isPublicChartId } from "@/shared/chart-public-id";
import { PLAY_SCORE_SCALE, type PlayRecord, type PlayRecordInput, type PlayScoreBoardDto, type PlayScoreDeleteDto, type PlayScoreHistoryDto, type PlayScoreHistoryQuery, type PlayScoreHistorySaveDto, type PlayScoreInput, type PlayScoreRowDto, type PlayScoreScope, type PlayScoreSubmitDto } from "@/shared/play-scores";
import { validateChartPreviewManifest } from "../charts/artifact";
import { verifiedCasManifest } from "../charts/cas-manifest";
import { publicChartAllowed, publicChartVisibilityQuery } from "../charts/publication";
import type { Db } from "../db/client";
import { chartPublications, chartPublicIds, charts, chartVersions, derivedObjects, playScoreRuns, playScores, user, userPublicIds } from "../db/schema";
import type { DbTransaction } from "../storage/contracts";
import { StorageError } from "../storage/errors";
import { withStorageTransaction } from "../storage/transactions";
import { UUID_PATTERN } from "../uuid";
import { notBlockedBetween, socialJournalExported } from "./social-privacy";

const BOARD_LIMIT = 25;
const HISTORY_LIMIT = 200;
const readSnapshot = { isolationLevel: "repeatable read", accessMode: "read only" } as const;
const missing = () => new StorageError(404, "NOT_FOUND");

async function playableScope(tx: DbTransaction, chartId: string, scope: PlayScoreScope, lock = false) {
  const identity = isPublicChartId(chartId) ? eq(chartPublicIds.publicId, BigInt(chartId))
    : UUID_PATTERN.test(chartId) ? eq(charts.id, chartId.toLowerCase()) : null;
  if (!identity) throw missing();
  const query = publicChartVisibilityQuery(tx.select({
    publicId: chartPublicIds.publicId, title: chartPublications.title, summary: chartVersions.summary,
    cas: chartVersions.casManifest, legacy: derivedObjects.properties, legacySize: derivedObjects.size,
  }).from(chartPublications).$dynamic()).where(and(publicChartAllowed(), identity, eq(chartVersions.id, scope.versionId)));
  const [row] = await (lock ? query.for("share", { of: [charts, chartPublications, chartVersions] }) : query);
  if (!row?.summary?.audio || !Array.isArray(row.summary.difficulties) || !row.summary.difficulties.some(d =>
    d?.difficulty === scope.difficulty && d.previewSupported === true && Number.isSafeInteger(d.noteCount) && (d.noteCount ?? 0) > 0)) throw missing();
  try {
    const assets = row.cas ? verifiedCasManifest(row.cas).preview
      : validateChartPreviewManifest(row.legacy?.chartPreview, row.legacySize ?? undefined).assets;
    if (!assets.some(asset => asset.role === "audio")) throw missing();
  } catch {
    throw missing();
  }
  return { chartPublicId: row.publicId, title: row.title };
}

function activeAccount(userId: string) {
  return and(eq(user.id, userId), eq(user.status, "active"));
}

async function requireActive(tx: DbTransaction, userId: string, lock = false) {
  const query = tx.select({ id: user.id }).from(user).where(activeAccount(userId)).$dynamic();
  const [row] = await (lock ? query.for("share") : query);
  if (!row) throw new StorageError(403, "ACCOUNT_INACTIVE");
}

function exportedPlayer() {
  return sql`${userPublicIds.journalSequence} <= ${socialJournalExported}`;
}

function boardRows(tx: DbTransaction, scope: PlayScoreScope, viewer?: string, onlyOwn = false) {
  return tx.select({ score: playScores, publicId: userPublicIds.publicId, name: user.name }).from(playScores)
    .innerJoin(user, eq(user.id, playScores.userId))
    .innerJoin(userPublicIds, eq(userPublicIds.userId, user.id))
    .where(and(eq(playScores.versionId, scope.versionId), eq(playScores.difficulty, scope.difficulty), eq(playScores.ruleVersion, scope.ruleVersion),
      eq(user.status, "active"), exportedPlayer(), viewer ? notBlockedBetween(viewer, user.id) : undefined,
      viewer && onlyOwn ? eq(user.id, viewer) : undefined));
}

function scoreStats(row: { achievementScaled: number; dxScore: number; dxMax: number; combo: number; notes: number }) {
  return { achievement: row.achievementScaled / PLAY_SCORE_SCALE, dxScore: row.dxScore, dxMax: row.dxMax, combo: row.combo, notes: row.notes };
}

function boardRow({ score, publicId, name }: Awaited<ReturnType<typeof boardRows>>[number]): PlayScoreRowDto {
  return { player: { publicId: publicId.toString(), name }, ...scoreStats(score), submittedAt: score.submittedAt.toISOString() };
}

function runRow(row: typeof playScoreRuns.$inferSelect): PlayRecord {
  return { id: row.id, chartId: row.chartPublicId.toString(), versionId: row.versionId, difficulty: row.difficulty, ruleVersion: row.ruleVersion, title: row.title,
    at: row.playedAt.getTime(), ...scoreStats(row), clear: row.clear, counts: row.counts, early: row.early, late: row.late, averageMs: row.averageMs };
}

export function readPlayScoreBoard(db: Db, chartId: string, scope: PlayScoreScope, viewer?: string, includeOwn = false): Promise<PlayScoreBoardDto> {
  return db.transaction(async tx => {
    await playableScope(tx, chartId, scope);
    const items = await boardRows(tx, scope, viewer).orderBy(
      desc(playScores.achievementScaled), desc(playScores.dxScore), asc(playScores.submittedAt), asc(userPublicIds.publicId),
    ).limit(BOARD_LIMIT);
    const own = viewer && includeOwn ? await ownScore(tx, scope, viewer) : null;
    return { ...scope, items: items.map(boardRow), own };
  }, readSnapshot);
}

async function ownScore(tx: DbTransaction, scope: PlayScoreScope, viewer: string): Promise<PlayScoreRowDto | null> {
  const [row] = await boardRows(tx, scope, viewer, true);
  return row ? boardRow(row) : null;
}

export function publishPlayScore(db: Db, userId: string, chartId: string, { runId, ...scope }: PlayScoreInput): Promise<PlayScoreSubmitDto> {
  return withStorageTransaction(db, async tx => {
    await requireActive(tx, userId, true);
    const { chartPublicId } = await playableScope(tx, chartId, scope, true);
    const [run] = await tx.select().from(playScoreRuns).where(and(eq(playScoreRuns.userId, userId), eq(playScoreRuns.id, runId),
      eq(playScoreRuns.chartPublicId, chartPublicId), eq(playScoreRuns.versionId, scope.versionId), eq(playScoreRuns.difficulty, scope.difficulty),
      eq(playScoreRuns.ruleVersion, scope.ruleVersion))).for("key share");
    if (!run) throw missing();
    const stats = { achievementScaled: run.achievementScaled, dxScore: run.dxScore, dxMax: run.dxMax, combo: run.combo, notes: run.notes };
    const [updated] = await tx.insert(playScores).values({ ...scope, ...stats, userId, runId }).onConflictDoUpdate({
      target: [playScores.versionId, playScores.difficulty, playScores.ruleVersion, playScores.userId],
      set: { ...stats, runId, submittedAt: sql`clock_timestamp()` },
      setWhere: sql`(${playScores.achievementScaled}, ${playScores.dxScore}) < (${stats.achievementScaled}, ${stats.dxScore})`,
    }).returning({ runId: playScores.runId });
    // A missing or unexported identity must not silently leave a public score behind.
    const own = await ownScore(tx, scope, userId);
    if (!own) throw missing();
    return { improved: Boolean(updated), own };
  });
}

export function removePlayScore(db: Db, userId: string, chartId: string, scope: PlayScoreScope): Promise<PlayScoreDeleteDto> {
  return withStorageTransaction(db, async tx => {
    await requireActive(tx, userId, true);
    await playableScope(tx, chartId, scope, true);
    const removed = await tx.delete(playScores).where(and(eq(playScores.userId, userId), eq(playScores.versionId, scope.versionId),
      eq(playScores.difficulty, scope.difficulty), eq(playScores.ruleVersion, scope.ruleVersion))).returning({ runId: playScores.runId });
    return { removed: removed.length > 0 };
  });
}

export function readPlayScoreHistory(db: Db, userId: string, { chartId, versionId, difficulty, ruleVersion }: PlayScoreHistoryQuery): Promise<PlayScoreHistoryDto> {
  return db.transaction(async tx => {
    await requireActive(tx, userId);
    const match = and(eq(playScoreRuns.userId, userId), chartId ? eq(playScoreRuns.chartPublicId, BigInt(chartId)) : undefined,
      versionId ? eq(playScoreRuns.versionId, versionId) : undefined, difficulty ? eq(playScoreRuns.difficulty, difficulty) : undefined,
      ruleVersion ? eq(playScoreRuns.ruleVersion, ruleVersion) : undefined);
    const items = await tx.select().from(playScoreRuns).where(match).orderBy(desc(playScoreRuns.playedAt), desc(playScoreRuns.id)).limit(HISTORY_LIMIT);
    const [best] = versionId ? await tx.select().from(playScoreRuns).where(match).orderBy(desc(playScoreRuns.achievementScaled),
      desc(playScoreRuns.dxScore), asc(playScoreRuns.playedAt), asc(playScoreRuns.id)).limit(1) : [];
    return { items: items.map(runRow), best: best ? runRow(best) : null };
  }, readSnapshot);
}

export function savePlayScoreRun(db: Db, userId: string, input: PlayRecordInput): Promise<PlayScoreHistorySaveDto> {
  return withStorageTransaction(db, async tx => {
    await requireActive(tx, userId, true);
    const { id, chartId, versionId, difficulty, ruleVersion, achievement, dxScore, dxMax, combo, notes, clear, counts, early, late, averageMs } = input;
    const key = and(eq(playScoreRuns.userId, userId), eq(playScoreRuns.id, id));
    const [existing] = await tx.select().from(playScoreRuns).where(key);
    let run = existing;
    if (!run) {
      const chart = await playableScope(tx, chartId, { versionId, difficulty, ruleVersion: ruleVersion ?? "b71c722" }, true);
      [run] = await tx.insert(playScoreRuns).values({ id, userId, versionId, difficulty, ruleVersion: ruleVersion ?? "b71c722", ...chart,
        achievementScaled: Math.round(achievement * PLAY_SCORE_SCALE), dxScore, dxMax, combo, notes, clear, counts, early, late, averageMs,
      }).onConflictDoNothing().returning();
      // A concurrent retry may have inserted the immutable run first.
      if (!run) [run] = await tx.select().from(playScoreRuns).where(key);
    }
    if (!run || run.chartPublicId.toString() !== chartId || run.versionId !== versionId || run.difficulty !== difficulty
      || (input.ruleVersion !== undefined && run.ruleVersion !== input.ruleVersion))
      throw new StorageError(409, "IDEMPOTENCY_CONFLICT");
    return { record: runRow(run) };
  });
}

export function removePlayScoreRun(db: Db, userId: string, id: string): Promise<PlayScoreDeleteDto> {
  return withStorageTransaction(db, async tx => {
    await requireActive(tx, userId, true);
    const removed = await tx.delete(playScoreRuns).where(and(eq(playScoreRuns.userId, userId), eq(playScoreRuns.id, id))).returning({ id: playScoreRuns.id });
    return { removed: removed.length > 0 };
  });
}
