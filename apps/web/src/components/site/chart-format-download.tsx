"use client";

import { Activity, useId, useState } from "react";
import useSWR from "swr";
import { ChevronDownIcon, DownloadIcon } from "lucide-react";
import { Button } from "@astrodx/ui/components/button";

import { ARCHIVE_FORMATS, saveBlobAsFile } from "@/lib/adx-archive-shared";
import {
  DIFFICULTY_DOT_CLASS,
  difficultySlotLabel,
  difficultyTone,
  type CatalogDifficulty,
  type ChartDownloadSpec,
} from "@/lib/catalog-shared";
import { playerCopy } from "@/lib/chart-export/player-copy";
import { exportCopy } from "@/lib/chart-export/copy";
import { getDictionary, type Locale } from "@/lib/i18n";
import { type LocalFiles, type LocalSelection, SonolusDownload } from "./sonolus-download";
import { AdxDownloadButton } from "./adx-download-button";
import { formatBytes } from "./downloads/format-bytes";
import { AssetChoices, SlotChoices } from "./download-selection";
import { formats, type Format, useChartPreferences } from "./download-preferences";
import { singleJobId, useDownloadsStore } from "./downloads/downloads-store";

const sonolusExtensions = ["level.gz", "scp"] as const;
type Difficulty = Pick<CatalogDifficulty, "slot" | "name" | "level">;

type Props = {
  spec: ChartDownloadSpec;
  id: string;
  credit?: string;
  difficulties: Difficulty[];
  locale: Locale;
};

export function ChartFormatDownload({ spec, id, difficulties, locale, credit }: Props) {
  const group = useId();
  const [prefs, update] = useChartPreferences();
  const { format } = prefs;
  const [files, setFiles] = useState<LocalFiles>({ template: [], media: [] });
  const preferred = useDownloadsStore(state => state.preferredFormat);
  const setPreferred = useDownloadsStore(state => state.setPreferredFormat);
  const jobId = singleJobId(spec.dir.trim());
  const active = useDownloadsStore(state => state.jobs.find(job => job.id === jobId && job.status !== "success")?.format);
  if (!spec.files.some(file => file.name === "maidata.txt" && file.url) || !difficulties.length) {
    return <AdxDownloadButton spec={spec} locale={locale} />;
  }

  const copy = playerCopy[locale];
  const simai = format === "simai";
  const byDifficulty = format === "ma2" || format === "json";
  const assets = spec.files.filter(file => prefs.files.includes(file.name));
  const withChart = assets.some(file => file.name === "maidata.txt");
  const slots = difficulties.map(item => item.slot).filter(slot => !prefs.slots || prefs.slots.includes(slot));
  const showSlots = byDifficulty || (simai && withChart && !active);
  const empty = simai && !active && !assets.length ? copy.noFiles : showSlots && !slots.length ? copy.noSlots : "";

  // Show a format picker only when the user actually has a choice.
  const extensions = format === "sonolus" ? sonolusExtensions : simai && assets.length > 1 ? ARCHIVE_FORMATS : [];
  const selected = simai ? active ?? preferred : prefs.collection ? "scp" : "level.gz";
  function choose(ext: (typeof extensions)[number]) {
    if (ext === "level.gz" || ext === "scp") update({ collection: ext === "scp" });
    else setPreferred(ext);
  }

  const single = {
    id, difficulties, locale,
    slot: prefs.single ?? (slots.length === 1 ? slots[0] : undefined),
    setSlot: (single: number) => update({ single }),
  };

  return (
    <div data-chart-download className="grid min-w-0 gap-3">
      <fieldset data-chart-formats className="flex min-w-0 border-b border-border">
        <legend className="sr-only">{exportCopy[locale].format}</legend>
        {(Object.keys(formats) as Format[]).map(value => (
          <label key={value} className="relative grow cursor-pointer">
            <input className="peer sr-only" type="radio" name={group} value={value}
              checked={format === value} onChange={() => update({ format: value })} />
            <span className="-mb-px flex min-h-11 items-center justify-center rounded-t border-b-2 border-transparent text-xs font-medium whitespace-nowrap text-muted-foreground transition-colors min-[360px]:text-[13px] hover:bg-primary/5 peer-checked:border-primary peer-checked:bg-primary/5 peer-checked:text-primary peer-focus-visible:outline-2 peer-focus-visible:-outline-offset-2 peer-focus-visible:outline-ring">
              {formats[value]}
            </span>
          </label>
        ))}
      </fieldset>
      {extensions.length > 0 && (
        <fieldset data-chart-extensions className="flex min-w-0 gap-1 rounded-xl bg-muted/70 p-1">
          <legend className="sr-only">{getDictionary(locale).detail.downloadFormatLabel}</legend>
          {extensions.map(ext => (
            <label key={ext} className="relative min-w-0 flex-1 cursor-pointer has-disabled:cursor-default">
              <input className="peer sr-only" type="radio" name={`${group}-ext`} value={ext} checked={selected === ext}
                disabled={simai && !!active && ext !== active}
                onChange={() => choose(ext)} />
              <span className="flex min-h-10 items-center justify-center rounded-lg border border-transparent font-mono text-xs font-medium text-muted-foreground transition-colors hover:bg-background/50 peer-checked:border-primary/20 peer-checked:bg-background peer-checked:text-primary peer-checked:shadow-xs peer-focus-visible:outline-2 peer-focus-visible:outline-ring peer-disabled:opacity-40">
                .{ext}
              </span>
            </label>
          ))}
        </fieldset>
      )}
      <div data-chart-action className="grid min-w-0 gap-2">
        {empty && <p role="status" className="text-sm text-muted-foreground">{empty}</p>}
        {/* Keep the live job in the dock when its controls are not on screen. */}
        <Activity mode={simai && !empty ? "visible" : "hidden"}>
          <AdxDownloadButton spec={{ ...spec, files: assets }} locale={locale} selection={{ slots: withChart ? slots : undefined }} />
        </Activity>
        {byDifficulty && !empty && <SelectedCharts id={id} slots={slots} format={format} locale={locale} />}
        {format === "sonolus" && (
          <SonolusOptions {...single} files={files} setFiles={setFiles} credit={credit} collection={prefs.collection} />
        )}
      </div>
      {simai && !active && (
        <AssetChoices locale={locale} files={spec.files} selected={assets.map(file => file.name)}
          change={values => update({ files: [...prefs.files.filter(name => !spec.files.some(file => file.name === name)), ...values] })} />
      )}
      {showSlots && <SlotChoices locale={locale} difficulties={difficulties} selected={slots} change={slots => update({ slots })} />}
    </div>
  );
}

async function loadDocument(id: string) {
  const { readChart } = await import("@/lib/chart-shards/reader");
  return readChart(id);
}

type SelectionFormat = "ma2" | "json";

async function loadSelection([, format, id, slots]: readonly [string, SelectionFormat, string, number[]]) {
  const [document, { chartSelection }] = await Promise.all([loadDocument(id), import("@/lib/chart-export/chart-zip")]);
  return chartSelection(document, format, slots);
}

function SelectedCharts({ id, locale, slots, format }: Pick<Props, "id" | "locale"> & { slots: number[]; format: SelectionFormat }) {
  const { catalogBrowser, preview } = getDictionary(locale);
  const { data, error, mutate } = useSWR(["selected-charts", format, id, slots] as const, loadSelection, {
    revalidateOnFocus: false, revalidateOnReconnect: false, revalidateIfStale: false, shouldRetryOnError: false,
  });
  if (!data) return error ? (
    <div className="flex flex-wrap items-center gap-2 text-sm" role="alert">
      {preview.loadFailedTitle}
      <Button type="button" variant="outline" size="touch" onClick={() => void mutate()}>{preview.retry}</Button>
    </div>
  ) : <p role="status" className="min-h-11 text-sm text-muted-foreground">{preview.loading}</p>;

  const copy = exportCopy[locale];
  const resolution = data.timing?.resolution;
  const digits = String(resolution).length;
  const filename = data.filename ?? `${id}.${format === "ma2" ? "ma2" : "inote.json"}.zip`;
  return (
    <div className="grid min-w-0 gap-2" data-chart-export={format} data-chart-clock={data.timing?.clock}>
      <Button type="button" size="touch" data-chart-file={data.filename ? format === "ma2" ? data.extension : "json" : `${format}-zip`}
        className="h-auto min-h-11 w-full gap-2 px-3 py-2 whitespace-normal"
        onClick={() => saveBlobAsFile(data.blob, filename)}>
        <DownloadIcon aria-hidden="true" data-icon="inline-start" />
        {catalogBrowser.download} <span className="font-mono text-xs">.{data.extension}</span>
      </Button>
      <p role="status" className="text-sm leading-relaxed text-muted-foreground">
        {formatBytes(data.blob.size)} · {data.filename
          ? format === "json" ? playerCopy[locale].json : copy.ma2
          : playerCopy[locale].selected.replace("{n}", String(slots.length))}
        {resolution && resolution !== 384 && (
          <span className="block">{copy.resolution} {digits > 12 ? copy.digits.replace("{n}", String(digits)) : resolution}</span>
        )}
        {data.warnings.map(key => <span className="block" key={key}>{copy[key]}</span>)}
        {data.warnings.length > 0 && <ReaderLink locale={locale} />}
      </p>
      {format === "json" && <SchemaLink />}
    </div>
  );
}

function ReaderLink({ locale }: { locale: Locale }) {
  return (
    <a className="inline-flex min-h-11 items-center font-medium text-primary underline underline-offset-4"
      href={process.env.NEXT_PUBLIC_INOTE_MA2_READER} download="iNote-MA2-reader.html">
      {exportCopy[locale].reader}
    </a>
  );
}

function SchemaLink() {
  return (
    <a className="inline-flex min-h-11 w-fit items-center gap-1.5 text-sm font-medium text-primary underline underline-offset-4"
      href="/schemas/inote-v1.schema.json" download="inote-v1.schema.json">
      <DownloadIcon aria-hidden="true" className="size-4" />JSON Schema · v1
    </a>
  );
}

type SelectProps = {
  locale: Locale;
  difficulty: Difficulty;
  choices: Difficulty[];
  setSlot: (slot: number) => void;
};

function DifficultySelect({ locale, difficulty, choices, setSlot }: SelectProps) {
  const { detail } = getDictionary(locale);
  return (
    <label className="relative flex min-w-0 items-center rounded border border-border bg-background">
      <span className="sr-only">{detail.tableDifficulty}</span>
      <span aria-hidden="true" className={`pointer-events-none absolute left-3 size-2.5 rounded-full ${DIFFICULTY_DOT_CLASS[difficultyTone(difficulty)]}`} />
      <select
        className="min-h-11 w-full min-w-0 appearance-none truncate rounded bg-transparent pr-9 pl-8 text-base font-medium focus-visible:outline-2 focus-visible:outline-ring sm:text-sm"
        value={difficulty.slot}
        onChange={event => setSlot(Number(event.target.value))}
      >
        {choices.map(item => (
          <option key={item.slot} value={item.slot} className="bg-background text-foreground">
            {difficultySlotLabel(item)} · {item.level}
          </option>
        ))}
      </select>
      <ChevronDownIcon aria-hidden="true" className="pointer-events-none absolute right-3 size-4 text-muted-foreground" />
    </label>
  );
}

async function loadLevel([, id, slot]: readonly [string, string, number]) {
  const [document, { prepareLevel }] = await Promise.all([loadDocument(id), import("@/lib/sonolus/level")]);
  return prepareLevel(document, id, slot);
}

function SonolusOptions({ id, difficulties, locale, slot, setSlot, credit, collection, files, setFiles }: Omit<Props, "spec"> & LocalSelection & {
  slot?: number;
  setSlot: (slot: number) => void;
  collection: boolean;
}) {
  const difficulty = difficulties.find(item => item.slot === slot)
    ?? difficulties.find(item => item.slot === 5) ?? difficulties[difficulties.length - 1];
  const { preview } = getDictionary(locale);
  const { data, error, mutate } = useSWR(["sonolus-level", id, difficulty.slot] as const, loadLevel, {
    revalidateOnFocus: false, revalidateOnReconnect: false, revalidateIfStale: false, shouldRetryOnError: false,
  });
  return (
    <div className="grid min-w-0 gap-3">
      <DifficultySelect locale={locale} setSlot={setSlot} difficulty={difficulty} choices={difficulties} />
      {data ? (
        <SonolusDownload collection={collection} key={data.name} files={files} setFiles={setFiles} prepared={data} credit={credit || "iNote"} locale={locale} />
      ) : error ? (
        <div className="flex flex-wrap items-center gap-2 text-sm" role="alert">
          {preview.loadFailedTitle}
          <Button type="button" variant="outline" size="touch" onClick={() => void mutate()}>{preview.retry}</Button>
        </div>
      ) : <p role="status" className="min-h-11 text-sm text-muted-foreground">{preview.loading}</p>}
    </div>
  );
}
