import { useId, useRef, useState } from "react";
import { publicDifficultyName } from "@/client/components/public-chart-card";
import { Button } from "@/client/components/ui/button";
import { ConfirmationDialog } from "@/client/components/ui/confirmation-dialog";
import { Select } from "@/client/components/ui/form-controls";
import { Input } from "@/client/components/ui/input";
import { m } from "@/paraglide/messages.js";
import { getLocale, localizeHref } from "@/paraglide/runtime.js";
import type { ChartDifficulty } from "@/shared/charts";
import { htmlLang } from "@/shared/i18n/locale";
import styles from "./play-records.module.css";
import type { PlayRecord } from "./play-storage";

export type PlayHistoryProps = {
  records: readonly PlayRecord[];
  onDelete?: (id: string) => Promise<void>;
  allCharts?: boolean;
  account?: boolean;
};

function difficultyName(slot: number) {
  return Number.isInteger(slot) && slot >= 1 && slot <= 7
    ? publicDifficultyName(slot as ChartDifficulty)
    : m.chart_difficulty({ difficulty: String(slot) });
}

function recordTitle(record: PlayRecord) {
  return record.title.trim() || m.play_history_untitled();
}

function historyFormat(locale: string) {
  return {
    date: new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short" }),
    number: new Intl.NumberFormat(locale),
    achievement: new Intl.NumberFormat(locale, { style: "percent", minimumFractionDigits: 4, maximumFractionDigits: 4 }),
    milliseconds: new Intl.NumberFormat(locale, { style: "unit", unit: "millisecond", maximumFractionDigits: 2, signDisplay: "exceptZero" }),
  };
}

function Stat({ name, value }: { name: string; value: string }) {
  return <div className={styles.stat}>
    <dt>{name}</dt>
    <dd>{value}</dd>
  </div>;
}

function HistoryEntry({ record, format, onRemove }: {
  record: PlayRecord;
  format: ReturnType<typeof historyFormat>;
  onRemove?: () => void;
}) {
  const titleId = useId();
  const dateId = useId();
  const title = recordTitle(record);
  const difficulty = difficultyName(record.difficulty);
  const date = new Date(record.at);
  const hasDate = !Number.isNaN(date.valueOf());
  const clear = record.clear === "FAILED" ? m.play_history_failed() : record.clear === "CLEAR" ? m.play_history_clear() : record.clear;
  const number = format.number.format;
  const judgments = [
    ["critical", m.play_history_critical(), record.counts.critical],
    ["perfect", m.play_history_perfect(), record.counts.perfect],
    ["great", m.play_history_great(), record.counts.great],
    ["good", m.play_history_good(), record.counts.good],
    ["miss", m.play_history_miss(), record.counts.miss],
    ["early", m.play_history_early(), record.early],
    ["late", m.play_history_late(), record.late],
  ] as const;
  return (
    <li className={styles.run}>
      <div className={styles.runHeader}>
        <div className={styles.track}>
          <h3 id={titleId} dir="auto">{title}</h3>
          <div className={styles.trackMeta}>
            <span className={styles.difficulty} data-difficulty={record.difficulty}>{difficulty}</span>
            {hasDate && <time id={dateId} dateTime={date.toISOString()}>{format.date.format(date)}</time>}
          </div>
          <p className={styles.version}>{m.play_history_version({ version: record.versionId })}</p>
        </div>
        <div className={styles.result}>
          <dl className={styles.achievement}>
            <dt>{m.play_scores_achievement()}</dt>
            <dd>{format.achievement.format(record.achievement / 100)}</dd>
          </dl>
          <span className={styles.clear} data-clear={record.clear}>{clear}</span>
        </div>
      </div>
      <dl className={styles.runStats}>
        <Stat name={m.play_history_combo()} value={`${number(record.combo)} / ${number(record.notes)}`} />
        <Stat name={m.play_history_dx_score()} value={`${number(record.dxScore)} / ${number(record.dxMax)}`} />
      </dl>
      <details className={styles.details}>
        <summary>{m.play_history_details()}</summary>
        <dl className={styles.judgments}>
          {judgments.map(([key, name, value]) => <Stat key={key} name={name} value={number(value)} />)}
          {record.averageMs !== null && <Stat name={m.play_history_average()} value={format.milliseconds.format(record.averageMs)} />}
        </dl>
      </details>
      <div className={styles.runActions}>
        <a className={`${styles.action} ${styles.primaryAction}`}
          href={localizeHref(`/charts/${encodeURIComponent(record.chartId)}/play?difficulty=${record.difficulty}`)}
          aria-label={m.play_history_play_label({ title, difficulty })}>
          {m.play_history_play()}
        </a>
        {onRemove && <Button className={styles.action} type="button" variant="ghost" size="sm"
          aria-describedby={hasDate ? `${titleId} ${dateId}` : titleId} onClick={onRemove}>{m.play_history_remove()}</Button>}
      </div>
    </li>
  );
}

/** The parent owns record scope, loading and refreshing the list after a deletion. */
export function PlayHistory({ records, onDelete, allCharts = false, account = false }: PlayHistoryProps) {
  const titleId = useId();
  const searchId = useId();
  const difficultyId = useId();
  const sortId = useId();
  const heading = useRef<HTMLHeadingElement>(null);
  const searchInput = useRef<HTMLInputElement>(null);
  const difficultySelect = useRef<HTMLSelectElement>(null);
  const [search, setSearch] = useState("");
  const [difficulty, setDifficulty] = useState("");
  const [sort, setSort] = useState<"recent" | "achievement">("recent");
  const [selected, setSelected] = useState<PlayRecord | null>(null);
  const [pending, setPending] = useState(false);
  const [removeError, setRemoveError] = useState(false);
  const locale = htmlLang(getLocale());
  const format = historyFormat(locale);
  const query = allCharts ? search.trim().toLocaleLowerCase(locale) : "";
  const slots = new Set(records.map((record) => record.difficulty));
  if (difficulty) slots.add(Number(difficulty));
  const displayed = records.filter((record) =>
    (!difficulty || String(record.difficulty) === difficulty) && (!query || recordTitle(record).toLocaleLowerCase(locale).includes(query)),
  ).sort((a, b) => sort === "achievement"
    ? b.achievement - a.achievement || b.dxScore - a.dxScore || b.at - a.at
    : b.at - a.at);

  async function remove() {
    if (!selected || !onDelete || pending) return;
    setPending(true);
    setRemoveError(false);
    try {
      await onDelete(selected.id);
      setSelected(null);
    } catch {
      setRemoveError(true);
    } finally {
      setPending(false);
    }
  }

  return (
    <section aria-labelledby={titleId} className={styles.panel}>
      <header className={styles.sectionHeader}>
        <h2 id={titleId} ref={heading} tabIndex={-1}>{account ? m.play_account_history_title() : m.play_history_title()}</h2>
        <p>{account ? m.play_account_history_note() : m.play_history_local()}</p>
      </header>
      {records.length > 0 && (
        <div className={styles.filters}>
          {allCharts && <div className={`${styles.filter} ${styles.search}`}>
            <label id={`${searchId}-label`} htmlFor={searchId}>{m.play_history_search()}</label>
            <Input className={styles.control} ref={searchInput} id={searchId} aria-labelledby={`${searchId}-label`} type="search" value={search} onChange={(event) => setSearch(event.currentTarget.value)} />
          </div>}
          <div className={styles.filter}>
            <label htmlFor={difficultyId}>{m.play_history_difficulty()}</label>
            <Select className={styles.control} ref={difficultySelect} id={difficultyId} value={difficulty} onChange={(event) => setDifficulty(event.currentTarget.value)}>
              <option value="">{m.play_history_all_difficulties()}</option>
              {[...slots].sort((a, b) => a - b).map((slot) => <option key={slot} value={slot}>{difficultyName(slot)}</option>)}
            </Select>
          </div>
          <div className={styles.filter}>
            <label htmlFor={sortId}>{m.play_history_sort()}</label>
            <Select className={styles.control} id={sortId} value={sort} onChange={(event) => setSort(event.currentTarget.value === "achievement" ? "achievement" : "recent")}>
              <option value="recent">{m.play_history_recent()}</option>
              <option value="achievement">{m.play_history_best()}</option>
            </Select>
          </div>
        </div>
      )}
      {displayed.length ? (
        <ol className={styles.ledger}>
          {displayed.map((record) => (
            <HistoryEntry key={JSON.stringify([record.chartId, record.versionId, record.difficulty, record.id])}
              record={record} format={format} onRemove={onDelete ? () => { setRemoveError(false); setSelected(record); } : undefined} />
          ))}
        </ol>
      ) : (
        <div className={styles.state}>
          <p role="status">{records.length ? m.play_history_no_matches() : m.play_history_empty()}</p>
          {records.length > 0 && <Button className={styles.action} type="button" variant="outline" size="sm" onClick={() => {
            setSearch("");
            setDifficulty("");
            (searchInput.current ?? difficultySelect.current)?.focus();
          }}>{m.play_history_reset_filters()}</Button>}
        </div>
      )}
      {onDelete && (
        <ConfirmationDialog
          open={selected !== null}
          onOpenChange={(open) => { if (!open && !pending) setSelected(null); }}
          title={m.play_history_remove()}
          description={account ? m.play_account_remove_confirm() : m.play_history_remove_confirm()}
          confirmLabel={m.play_history_remove()}
          cancelLabel={m.play_history_cancel()}
          pending={pending}
          onConfirm={() => { void remove(); }}
          fallbackFocus={() => heading.current}
        >
          {selected && <p className="break-words font-medium" dir="auto">{recordTitle(selected)}</p>}
          {removeError && <p role="alert" className="mt-2 text-destructive">{m.play_history_remove_error()}</p>}
        </ConfirmationDialog>
      )}
    </section>
  );
}
