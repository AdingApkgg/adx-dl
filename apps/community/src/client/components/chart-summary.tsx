import { m } from "@/paraglide/messages.js";
import { hardestDifficulties, PublicDifficultyPill } from "./public-chart-card";
import type { ChartImportSummary } from "@/shared/charts";

export function chartWarningMessage(code: string): string {
  switch (code) {
    case "LEGACY_SINGLE_DIFFICULTY": return m.chart_warning_legacy();
    case "EMPTY_DIFFICULTY": return m.chart_warning_empty();
    case "PREVIEW_UNSUPPORTED":
    case "UNKNOWN_TOKEN":
    case "NOTE_OUT_OF_RANGE":
    case "MISSING_START_BPM": return m.chart_warning_unsupported();
    case "AUDIO_MISSING": return m.chart_warning_audio();
    case "ASSET_NOT_PREVIEWED": return m.chart_warning_asset();
    case "WARNINGS_TRUNCATED": return m.chart_warning_truncated();
    default: return code;
  }
}

export function ChartSummary({ summary }: { summary: ChartImportSummary }) {
  const difficulties = hardestDifficulties(summary.difficulties);

  return <div className="community-chart-summary space-y-3 text-base">
    <dl className="grid grid-cols-2 gap-2">
      <div className="min-w-0 rounded-md border border-border bg-background p-2.5">
        <dt className="text-muted-foreground">{m.chart_audio()}</dt>
        <dd className="mt-1 [overflow-wrap:anywhere]">{summary.audio ? summary.audio.mime : m.chart_silent()}</dd>
      </div>
      <div className="min-w-0 rounded-md border border-border bg-background p-2.5">
        <dt className="text-muted-foreground">{m.chart_cover()}</dt>
        <dd className="mt-1">{summary.hasCover ? m.chart_present() : m.chart_missing()}</dd>
      </div>
    </dl>
    {difficulties.length ? <ul className="community-difficulty-rows space-y-2">
      {difficulties.map(row => (
        <li className="min-w-0 space-y-1 [overflow-wrap:anywhere]" key={row.difficulty} data-difficulty-slot={row.difficulty}>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <PublicDifficultyPill row={row} />
            {row.noteCount === null || row.durationMs === null ? <span className="text-muted-foreground">{m.chart_metadata_unknown()}</span> : null}
            {row.noteCount !== null ? <span>{m.chart_notes({ count: String(row.noteCount) })}</span> : null}
            {row.durationMs !== null ? <span className="tabular-nums">{Math.ceil(row.durationMs / 1000)} s</span> : null}
          </div>
          {row.designer ? <p className="text-muted-foreground">{m.chart_metadata_designer()}: {row.designer}</p> : null}
        </li>
      ))}
    </ul> : null}
    {summary.warnings.length ? <div role="status" className="rounded-md border p-3">
      <p>{m.chart_warnings()}</p>
      <ul>{summary.warnings.map((warning, index) => <li key={index}>
        {chartWarningMessage(warning.code)}{warning.difficulty ? ` · ${m.chart_difficulty({ difficulty: String(warning.difficulty) })}` : ""}
      </li>)}</ul>
    </div> : null}
  </div>;
}
