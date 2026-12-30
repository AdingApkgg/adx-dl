import type { ReactNode } from "react";
import { DIFFICULTY_DOT_CLASS, difficultySlotLabel, difficultyTone, type CatalogDifficulty, type ChartDownloadSpec } from "@/lib/catalog-shared";
import { playerCopy } from "@/lib/chart-export/player-copy";
import { getDictionary, type Locale } from "@/lib/i18n";
import { formatBytes } from "./downloads/format-bytes";

function Choices<T extends string | number>({ locale, title, items, values, change, group }: {
  locale: Locale;
  title: string;
  items: { key: T; content: ReactNode }[];
  values: T[];
  change: (values: T[], all: boolean) => void;
  group: "assets" | "slots";
}) {
  const copy = playerCopy[locale];
  const all = items.every(item => values.includes(item.key));
  return (
    <fieldset data-chart-selection={group} className="min-w-0">
      <legend className="sr-only">{title}</legend>
      <div className="mb-1 flex min-h-8 items-center justify-between gap-1 text-sm">
        <span aria-hidden="true" className="font-medium">{title} <span className="text-xs tabular-nums text-muted-foreground">{values.length}/{items.length}</span></span>
        <button type="button" className="min-h-8 cursor-pointer rounded-sm px-2 text-xs font-medium text-primary hover:bg-primary/5 focus-visible:outline-2 focus-visible:outline-ring"
          onClick={() => change(all ? [] : items.map(item => item.key), !all)}>
          {all ? copy.clear : copy.all}
        </button>
      </div>
      <div className="grid min-w-0 grid-cols-2 gap-1.5">
        {items.map(({ key, content }) => (
          <label key={key} className="flex min-h-11 min-w-0 cursor-pointer items-center gap-1.5 rounded-lg border border-border px-2 py-1.5 text-xs transition-colors hover:border-primary/60 has-checked:border-primary/40 has-checked:bg-primary/5 has-focus-visible:outline-2 has-focus-visible:outline-ring">
            <input type="checkbox" className="size-4 shrink-0 accent-primary" value={key} checked={values.includes(key)}
              onChange={event => {
                const next = event.target.checked ? [...values, key] : values.filter(item => item !== key);
                // Only the All action should opt into unseen slots on other songs.
                change(next, false);
              }} />
            {content}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

export function AssetChoices({ locale, files, selected, change }: {
  locale: Locale;
  files: ChartDownloadSpec["files"];
  selected: string[];
  change: (values: string[]) => void;
}) {
  const copy = playerCopy[locale];
  const labels: Record<string, string> = copy.assets;
  return (
    <Choices group="assets" locale={locale} title={copy.files} values={selected} change={change}
      items={files.map(file => ({
        key: file.name,
        content: (
          <span className="grid min-w-0 gap-0.5">
            <span className="flex flex-wrap items-baseline gap-x-1 font-medium">
              {labels[file.name]}
              {!!file.bytes && <span className="text-[10px] font-normal text-muted-foreground">{formatBytes(file.bytes)}</span>}
            </span>
            <span className="font-mono text-[11px] break-all text-muted-foreground">{file.name}</span>
          </span>
        ),
      }))} />
  );
}

export function SlotChoices({ locale, difficulties, selected, change }: {
  locale: Locale;
  difficulties: Pick<CatalogDifficulty, "slot" | "name" | "level">[];
  selected: number[];
  change: (values: number[] | null) => void;
}) {
  return (
    <Choices group="slots" locale={locale} title={getDictionary(locale).detail.tableDifficulty}
      values={selected} change={(values, all) => change(all ? null : values)}
      items={difficulties.map(item => ({
        key: item.slot,
        content: (
          <span className="flex min-w-0 grow flex-wrap items-center gap-x-1.5 font-medium">
            <span className="inline-flex items-center gap-1">
              <span aria-hidden="true" className={`size-2 shrink-0 rounded-full ${DIFFICULTY_DOT_CLASS[difficultyTone(item)]}`} />
              {difficultySlotLabel(item)}
            </span>
            <span className="ml-auto tabular-nums text-muted-foreground">{item.level}</span>
          </span>
        ),
      }))} />
  );
}
