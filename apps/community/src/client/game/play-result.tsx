import { type ReactNode, useEffect, useId, useRef } from "react";
import { m } from "@/paraglide/messages.js";
import styles from "./play.module.css";
import type { PlayResult } from "./wm-player";

// Display bands only; the judge remains the authority for achievement and clear status.
const GRADES = [
  [100.5, "SSS+"], [100, "SSS"], [99.5, "SS+"], [99, "SS"],
  [98, "S+"], [97, "S"], [94, "AAA"], [90, "AA"], [80, "A"],
  [75, "BBB"], [70, "BB"], [60, "B"], [50, "C"],
] as const;

export function PlayResultCard({ result, saveStatus, account = false, cover, difficultyLabel, previousBest, actions }: {
  result: PlayResult;
  saveStatus: "saving" | "saved" | "error" | null;
  account?: boolean;
  cover?: ReactNode;
  difficultyLabel?: string;
  previousBest?: number;
  actions?: ReactNode;
}) {
  const heading = useRef<HTMLHeadingElement>(null);
  const judgmentHeading = useId();
  const timingHeading = useId();
  useEffect(() => { heading.current?.focus({ preventScroll: true }); }, []);
  const { record, timing, histogram } = result;
  const peak = Math.max(1, ...histogram.bins);
  const zero = histogram.bins.length * -histogram.minMs / (histogram.maxMs - histogram.minMs);
  const grade = GRADES.find(([threshold]) => record.achievement >= threshold)?.[1] ?? "D";
  const delta = !result.interrupted && previousBest !== undefined
    ? Math.round(record.achievement * 10_000) - Math.round(previousBest * 10_000) : null;
  const clear = record.clear === "FAILED" ? m.play_history_failed() : record.clear === "CLEAR" ? m.play_history_clear() : record.clear;
  const judgments = [
    ["critical", m.play_history_critical()], ["perfect", m.play_history_perfect()],
    ["great", m.play_history_great()], ["good", m.play_history_good()], ["miss", m.play_history_miss()],
  ] as const;
  return <section className={styles.result} aria-labelledby="play-result">
    <header className={styles.resultHeader}>
      {cover && <div className={styles.cover}>{cover}</div>}
      <div className={styles.resultIdentity}>
        <h2 id="play-result" tabIndex={-1} ref={heading}>{m.play_result()}</h2>
        <p className={styles.songTitle}>{record.title || m.play_history_untitled()}</p>
        {difficultyLabel && <p className={styles.difficulty}>{difficultyLabel}</p>}
      </div>
    </header>

    <div className={styles.scorePlate}>
      <dl className={styles.score}>
        <div className={styles.achievement}>
          <dt>{m.play_scores_achievement()}</dt><dd>{record.achievement.toFixed(4)}%</dd>
          {delta !== null && <dd className={styles.bestDelta} data-gain={delta > 0 || undefined}>
            {m.play_previous_best_delta({ value: `${delta > 0 ? "+" : ""}${(delta / 10_000).toFixed(4)}%` })}
          </dd>}
        </div>
        <div className={styles.grade}>
          <dt>{m.play_result_grade()}</dt><dd>{grade}</dd>
        </div>
      </dl>
      <div className={styles.scoreMeta}>
        <span className={styles.clear} data-failed={record.clear === "FAILED" || undefined}>{clear}</span>
        <dl className={styles.runStats}>
          <div><dt>{m.play_history_combo()}</dt><dd>{record.combo} / {record.notes}</dd></div>
          <div><dt>{m.play_history_dx_score()}</dt><dd>{record.dxScore} / {record.dxMax}</dd></div>
        </dl>
      </div>
    </div>

    <div className={styles.resultFooter}>
      {actions && <div className={styles.resultActions}>{actions}</div>}
      <p role={saveStatus === "error" ? "alert" : "status"} className={styles.saveStatus}>
        {result.interrupted ? m.play_practice_result() : saveStatus === "saved" ? (account ? m.play_account_saved() : m.play_saved())
          : saveStatus === "error" ? (account ? m.play_account_save_error() : m.play_save_error()) : m.play_saving()}
      </p>
    </div>

    <div className={styles.breakdown}>
      <section className={styles.judgments} aria-labelledby={judgmentHeading}>
        <h3 id={judgmentHeading}>{m.play_history_details()}</h3>
        <dl className={styles.judgmentList}>
          {judgments.map(([key, label]) => {
            const count = record.counts[key];
            return <div key={key} className={styles.judgment} data-judgment={key}>
              <dt>{label}</dt>
              <dd><span className={styles.density} aria-hidden="true"><span style={{ inlineSize: `${record.notes ? count / record.notes * 100 : 0}%` }} /></span><span>{count}</span></dd>
            </div>;
          })}
        </dl>
      </section>
      <section className={styles.timing} aria-labelledby={timingHeading}>
        <h3 id={timingHeading}>{m.play_timing_chart()}</h3>
        <dl className={styles.timingSides}>
          <div className={styles.early}><dt>{m.play_history_early()}</dt><dd>{timing.fast}</dd></div>
          <div className={styles.late}><dt>{m.play_history_late()}</dt><dd>{timing.late}</dd></div>
        </dl>
        {histogram.count > 0 && <div className={styles.histogram} aria-hidden="true">
          <svg viewBox={`0 0 ${histogram.bins.length} 16`} preserveAspectRatio="none" aria-hidden="true">
            <path d={`M${zero} 0v16`} stroke="currentColor" strokeDasharray="1 1" strokeWidth="0.25" />
            {histogram.bins.map((count, bin) => count > 0 && <rect key={`bin-${bin}`}
              className={bin < zero ? styles.early : styles.late} x={bin} y={16 - 15 * count / peak}
              width="0.75" height={15 * count / peak} fill="currentColor" />)}
          </svg>
          <div className={styles.timingAxis}><span>{histogram.minMs} ms</span><span>0 ms</span><span>+{histogram.maxMs} ms</span></div>
        </div>}
        <dl className={styles.timingStats}>
          <div><dt>{m.play_history_average()}</dt><dd>{timing.avgMs == null ? "—" : `${timing.avgMs.toFixed(2)} ms`}</dd></div>
          <div><dt>{m.play_timing_deviation()}</dt><dd>{timing.stdDevMs == null ? "—" : `${timing.stdDevMs.toFixed(2)} ms`}</dd></div>
        </dl>
      </section>
    </div>

  </section>;
}
