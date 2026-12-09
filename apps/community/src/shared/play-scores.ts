import { z } from "zod";
import { isPublicChartId } from "./chart-public-id";

export const PLAY_SCORE_SCALE = 10_000;
const MAX_NOTES = 1_048_576;
const noteCount = z.int().min(0).max(MAX_NOTES);
export const playRunIdSchema = z.uuid().transform(id => id.toLowerCase());
const publicChartId = z.string().refine(isPublicChartId);
const difficulty = z.int().min(1).max(7);
const queryDifficulty = z.string().regex(/^[1-7]$/);

const scope = z.object({ versionId: playRunIdSchema, difficulty });
const wireScope = scope.extend({ difficulty: queryDifficulty }).strict();
export const playScoreQuerySchema = wireScope.extend({ difficulty: queryDifficulty.transform(Number) });
export const playScoreSubmitSchema = scope.extend({ runId: playRunIdSchema }).strict();
export const playScoreHistoryQuerySchema = wireScope.extend({ chartId: publicChartId })
  .partial().refine(({ chartId, versionId, difficulty: level }) =>
    (versionId === undefined && level === undefined) || (chartId !== undefined && versionId !== undefined && level !== undefined));

export const playRecordSchema = scope.extend({
  id: playRunIdSchema,
  chartId: publicChartId,
  // Kept for compatibility with the player; the server replaces both with trusted metadata.
  title: z.string().max(512),
  at: z.int().nonnegative(),
  // The engine accumulates floating point contributions. Allow representation noise at 101.
  achievement: z.number().min(0).max(101 + 1e-8),
  clear: z.enum(["FAILED", "CLEAR", "FC", "FC+", "AP", "AP+"]),
  combo: noteCount,
  notes: noteCount.min(1),
  dxScore: z.int().min(0).max(MAX_NOTES * 3),
  dxMax: z.int().min(3).max(MAX_NOTES * 3),
  counts: z.strictObject({ critical: noteCount, perfect: noteCount, great: noteCount, good: noteCount, miss: noteCount }),
  early: noteCount,
  late: noteCount,
  // Slide tails can finish early by more than a judgment window. Bound by the hour-long preview.
  averageMs: z.number().min(-3_610_000).max(3_610_000).nullable(),
}).strict().refine(record => {
  const { critical, perfect, great, good, miss } = record.counts;
  return record.dxMax === record.notes * 3 && record.dxScore === 3 * critical + 2 * perfect + great
    && record.combo <= record.notes - miss && critical + perfect + great + good + miss === record.notes
    && record.early + record.late <= record.notes;
});

export type PlayScoreScope = z.output<typeof scope>;
export type PlayScoreInput = z.output<typeof playScoreSubmitSchema>;
export type PlayScoreHistoryQuery = Partial<PlayScoreScope & { chartId: string }>;
export type PlayRecord = z.output<typeof playRecordSchema>;

/** Unverified, voluntarily published game results. No private run ID, statistics or timings. */
export type PlayScoreRowDto = Pick<PlayRecord, "achievement" | "dxScore" | "dxMax" | "combo" | "notes"> & {
  player: { publicId: string; name: string };
  submittedAt: string;
};
export type PlayScoreBoardDto = PlayScoreScope & { items: PlayScoreRowDto[]; own: PlayScoreRowDto | null };
export type PlayScoreSubmitDto = { improved: boolean; own: PlayScoreRowDto };
export type PlayScoreDeleteDto = { removed: boolean };
export type PlayScoreHistoryDto = { items: PlayRecord[]; best: PlayRecord | null };
export type PlayScoreHistorySaveDto = { record: PlayRecord };
