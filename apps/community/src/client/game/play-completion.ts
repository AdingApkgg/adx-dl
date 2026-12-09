import type { ChartPlayInput } from "@/shared/community-stats";
import type { PlayRecord } from "./play-storage";
import type { PlayResult } from "./wm-player";

const playDifficulties = [1, 2, 3, 4, 5, 6, 7] as const;

type CompletionActions = {
  report: (input: ChartPlayInput) => Promise<void>;
  save: (record: PlayRecord) => Promise<unknown>;
};

export async function completePlay(
  { interrupted, record }: PlayResult, { report, save }: CompletionActions, { retry = false } = {},
): Promise<boolean> {
  if (interrupted) return false;
  // Count the chart at most once from this view, independently of score persistence.
  const difficulty = playDifficulties.find(slot => slot === record.difficulty);
  if (!retry && difficulty !== undefined) void report({ publicId: record.chartId, versionId: record.versionId, difficulty }).catch(() => {});
  await save(record);
  return true;
}
