import { sql, type SQLWrapper } from "drizzle-orm";
import { bigint, check, doublePrecision, foreignKey, index, integer, jsonb, pgTable, primaryKey, smallint, text, timestamp, uuid } from "drizzle-orm/pg-core";
import type { PlayRecord } from "@/shared/play-scores";
import { user } from "./auth";
import { chartVersions } from "./charts";

const time = { withTimezone: true } as const;
const statistics = () => ({
  achievementScaled: integer().notNull(),
  dxScore: integer().notNull(),
  dxMax: integer().notNull(),
  combo: integer().notNull(),
  notes: integer().notNull(),
});

type StatisticsColumns = Record<keyof ReturnType<typeof statistics>, SQLWrapper>;
const validStatistics = (t: StatisticsColumns) => sql`${t.notes} between 1 and 1048576 and ${t.dxMax} = ${t.notes} * 3
  and ${t.dxScore} between 0 and ${t.dxMax} and ${t.combo} between 0 and ${t.notes}`;

export const playScoreRuns = pgTable("play_score_runs", {
  userId: text().notNull().references(() => user.id, { onDelete: "cascade" }),
  id: uuid().notNull(),
  // Snapshot of the server-resolved public ID. Version, not public numbering, owns the lifecycle.
  chartPublicId: bigint({ mode: "bigint" }).notNull(),
  versionId: uuid().notNull().references(() => chartVersions.id, { onDelete: "cascade" }),
  ruleVersion: text().$type<PlayRecord["ruleVersion"]>().notNull().default("b71c722"),
  difficulty: smallint().notNull(),
  title: text().notNull(),
  playedAt: timestamp(time).notNull().default(sql`clock_timestamp()`),
  ...statistics(),
  clear: text().$type<PlayRecord["clear"]>().notNull(),
  counts: jsonb().$type<PlayRecord["counts"]>().notNull(),
  early: integer().notNull(),
  late: integer().notNull(),
  averageMs: doublePrecision(),
}, t => [
  primaryKey({ columns: [t.userId, t.id] }),
  check("play_score_runs_difficulty_check", sql`${t.difficulty} between 1 and 7`),
  check("play_score_runs_rule_version_check", sql`${t.ruleVersion} in ('b71c722', 'c2ed50a')`),
  check("play_score_runs_achievement_scaled_check", sql`${t.achievementScaled} between 0 and 1010000`),
  check("play_score_runs_clear_check", sql`${t.clear} in ('FAILED', 'CLEAR', 'FC', 'FC+', 'AP', 'AP+')`),
  check("play_score_runs_average_ms_check", sql`${t.averageMs} between -3610000 and 3610000`),
  check("play_score_runs_statistics_check", validStatistics(t)),
  check("play_score_runs_timing_check", sql`${t.early} between 0 and ${t.notes} and ${t.late} between 0 and ${t.notes} - ${t.early}`),
  index("play_score_runs_recent_idx").on(t.userId, t.playedAt.desc(), t.id.desc()),
  index("play_score_runs_chart_recent_idx").on(t.userId, t.chartPublicId, t.playedAt.desc(), t.id.desc()),
  index("play_score_runs_best_idx").on(t.userId, t.chartPublicId, t.versionId, t.difficulty, t.ruleVersion, t.achievementScaled.desc(), t.dxScore.desc(), t.playedAt, t.id),
  index("play_score_runs_version_idx").on(t.versionId),
]);

export const playScores = pgTable("play_scores", {
  versionId: uuid().notNull().references(() => chartVersions.id, { onDelete: "cascade" }),
  ruleVersion: text().$type<PlayRecord["ruleVersion"]>().notNull().default("b71c722"),
  difficulty: smallint().notNull(),
  userId: text().notNull().references(() => user.id, { onDelete: "cascade" }),
  runId: uuid().notNull(),
  ...statistics(),
  submittedAt: timestamp(time).notNull().default(sql`clock_timestamp()`),
}, t => [
  primaryKey({ columns: [t.versionId, t.difficulty, t.ruleVersion, t.userId] }),
  foreignKey({ name: "play_scores_user_id_run_id_fkey", columns: [t.userId, t.runId], foreignColumns: [playScoreRuns.userId, playScoreRuns.id] }).onDelete("cascade"),
  check("play_scores_difficulty_check", sql`${t.difficulty} between 1 and 7`),
  check("play_scores_rule_version_check", sql`${t.ruleVersion} in ('b71c722', 'c2ed50a')`),
  check("play_scores_achievement_scaled_check", sql`${t.achievementScaled} between 0 and 1010000`),
  check("play_scores_statistics_check", validStatistics(t)),
  index("play_scores_rank_idx").on(t.versionId, t.difficulty, t.ruleVersion, t.achievementScaled.desc(), t.dxScore.desc(), t.submittedAt),
  index("play_scores_run_idx").on(t.userId, t.runId),
]);
