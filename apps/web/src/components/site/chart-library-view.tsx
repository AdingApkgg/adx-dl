"use client";

import * as React from "react";
import Link from "next/link";
import useSWR from "swr";
import { ChevronRightIcon, DownloadIcon, FolderOpenIcon, LibraryBigIcon, Music2Icon, PencilIcon, SearchIcon, Trash2Icon } from "lucide-react";
import { Button } from "@astrodx/ui/components/button";
import { Input } from "@astrodx/ui/components/input";
import { cn } from "@astrodx/ui/lib/utils";
import { formatEntryArtist, formatEntryTitle } from "@/lib/catalog-shared";
import { jsonFetcher } from "@/lib/swr-fetcher";
import type { LibraryCatalog } from "@/lib/chart-library/catalog";
import { buildLocalePath, getHtmlLang, type Locale } from "@/lib/i18n";
import { chartLibraryCopy, LIBRARY_CHANGED_EVENT } from "@/lib/chart-library/copy";
import type { LibraryChart, LibraryChartPatch } from "@/lib/chart-library/model";
import { archiveComponent, cleanLibraryName, DEFAULT_NAME_TEMPLATE, libraryExportCharts, renderLibraryName } from "@/lib/chart-library/naming";
import { readChartLibrary, removeFromChartLibrary, updateChartLibrary } from "./downloads/persistence";
import { newBatchJobId, useDownloadsStore } from "./downloads/downloads-store";
import { CabinetBadge } from "./cabinet-badge";
import { DifficultyPill } from "./difficulty-pill";
import { EntryCover } from "./entry-cover";

const PAGE_SIZE = 60;
const FIELD_CLASS = "mt-1 flex min-h-11 w-full rounded-lg border border-border bg-background px-3 text-sm focus-visible:outline-2 focus-visible:outline-ring";
type Operation = "rename" | "group" | "export" | "remove";
type Sort = "recent" | "name" | "group";
type Notice = { message: string; error?: boolean };

export function ChartLibraryView({ locale }: { locale: Locale }) {
  const copy = chartLibraryCopy(locale);
  const [rows, setRows] = React.useState<LibraryChart[] | null>(null);
  const { data: catalog } = useSWR<LibraryCatalog>(rows?.length ? "/library/catalog.json" : null, jsonFetcher);
  const [selected, setSelected] = React.useState<ReadonlySet<string>>(new Set());
  const [search, setSearch] = React.useState("");
  const [filter, setFilter] = React.useState<string | null>(null);
  const [sort, setSort] = React.useState<Sort>("recent");
  const [page, setPage] = React.useState(0);
  const [operation, setOperation] = React.useState<Operation | null>(null);
  const [working, setWorking] = React.useState(false);
  const busy = React.useRef(false);
  const [notice, setNotice] = React.useState<Notice | null>(null);
  const [undo, setUndo] = React.useState<LibraryChartPatch[] | null>(null);
  const [renameMode, setRenameMode] = React.useState<"template" | "replace">("template");
  const [template, setTemplate] = React.useState(DEFAULT_NAME_TEMPLATE);
  const [find, setFind] = React.useState("");
  const [replacement, setReplacement] = React.useState("");
  const [groupInput, setGroupInput] = React.useState("");
  const [exportName, setExportName] = React.useState<string>(copy.library);
  const [format, setFormat] = React.useState<"adx" | "zip" | "tar.gz">("adx");
  const dialog = React.useRef<HTMLDialogElement>(null);
  const dialogTitleId = React.useId();
  const groupsListId = React.useId();
  const chartInputPrefix = React.useId();
  const startBatch = useDownloadsStore((state) => state.startBatch);

  React.useEffect(() => {
    let current = true;
    let sequence = 0;
    const refresh = () => {
      const request = ++sequence;
      void readChartLibrary().then((charts) => {
        if (!current || request !== sequence) return;
        setRows(charts);
        const available = new Set(charts.map((chart) => chart.id));
        setSelected((previous) => new Set([...previous].filter((id) => available.has(id))));
      }, () => {
        if (!current || request !== sequence) return;
        setRows((previous) => previous ?? []);
        setNotice({ message: copy.storageError, error: true });
      });
    };
    refresh();
    window.addEventListener(LIBRARY_CHANGED_EVENT, refresh);
    window.addEventListener("focus", refresh);
    return () => {
      current = false;
      window.removeEventListener(LIBRARY_CHANGED_EVENT, refresh);
      window.removeEventListener("focus", refresh);
    };
  }, [copy.storageError]);

  React.useEffect(() => {
    const element = dialog.current;
    if (operation && element && !element.open) element.showModal();
    if (!operation && element?.open) element.close();
  }, [operation]);

  const normalize = (value: string) => value.normalize("NFKC").toLowerCase();
  const languageTag = getHtmlLang(locale);
  const ordered = React.useMemo(() => [...(rows ?? [])].sort((a, b) => {
    const byName = a.name.localeCompare(b.name, languageTag) || a.id.localeCompare(b.id);
    if (sort === "name") return byName;
    if (sort === "group") return a.group.localeCompare(b.group, languageTag) || byName;
    return b.downloadedAt - a.downloadedAt || byName;
  }), [rows, sort, languageTag]);
  const groups = React.useMemo(() => {
    const counts = new Map<string, number>();
    for (const chart of ordered) counts.set(chart.group, (counts.get(chart.group) ?? 0) + 1);
    return [...counts].sort(([a], [b]) => a.localeCompare(b, languageTag));
  }, [ordered, languageTag]);

  const effectiveFilter = filter === null || groups.some(([name]) => name === filter) ? filter : null;
  const keyword = normalize(search.trim());
  const matches = ordered.filter((chart) => {
    if (effectiveFilter !== null && chart.group !== effectiveFilter) return false;
    if (!keyword) return true;
    const entry = catalog?.[chart.id];
    return normalize([
      chart.name, chart.title, chart.group, entry?.title, entry?.title_en, entry?.artist, entry?.artist_en,
    ].filter(Boolean).join(" ")).includes(keyword);
  });
  const selectedCharts = ordered.filter((chart) => selected.has(chart.id));
  const pageCount = Math.max(1, Math.ceil(matches.length / PAGE_SIZE));
  const activePage = Math.min(page, pageCount - 1);
  const visible = matches.slice(activePage * PAGE_SIZE, (activePage + 1) * PAGE_SIZE);
  const previews = operation === "rename" ? selectedCharts.map((chart, index) => ({
    chart,
    name: renameMode === "template" ? renderLibraryName(template, chart, index, copy.ungrouped)
      : cleanLibraryName(find ? chart.name.replaceAll(find, () => replacement) : chart.name),
  })) : [];

  function toggle(id: string) {
    setSelected((previous) => {
      const next = new Set(previous);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function open(next: Operation) {
    if (next === "group") setGroupInput(selectedCharts.every((chart) => chart.group === selectedCharts[0]?.group) ? selectedCharts[0]?.group ?? "" : "");
    if (next === "rename") setTemplate(selectedCharts.length === 1 ? selectedCharts[0].name : "{name}");
    setOperation(next);
  }

  async function perform(task: () => Promise<void>, error: string) {
    if (busy.current) return;
    busy.current = true;
    setWorking(true);
    try {
      await task();
      setOperation(null);
    } catch {
      setNotice({ message: error, error: true });
    } finally {
      busy.current = false;
      setWorking(false);
    }
  }

  const applyChanges = () => perform(async () => {
    const changes: LibraryChartPatch[] = operation === "rename"
      ? previews.map(({ chart, name }) => ({ id: chart.id, name }))
      : selectedCharts.map((chart) => ({ id: chart.id, group: cleanLibraryName(groupInput) }));
    await updateChartLibrary(changes);
    setUndo(selectedCharts.map((chart) => operation === "rename"
      ? { id: chart.id, name: chart.name } : { id: chart.id, group: chart.group }));
    setNotice({ message: copy.updated });
  }, copy.storageError);

  const exportSelection = () => perform(async () => {
    const jobIds = await startBatch({
      id: newBatchJobId(),
      title: archiveComponent(exportName, "Charts"),
      charts: libraryExportCharts(selectedCharts),
      includeVideo: true,
      grouping: "version",
      format,
    });
    if (!jobIds.length) throw new Error("No export jobs");
    setNotice({ message: copy.exportQueued });
  }, copy.exportError);

  const deleteSelection = () => perform(async () => {
    await removeFromChartLibrary(selectedCharts.map((chart) => chart.id));
    setUndo(null);
    setNotice({ message: copy.removed });
  }, copy.storageError);

  const heading = operation === "rename" ? copy.rename : operation === "group" ? copy.move : operation === "export" ? copy.export : copy.remove;
  const validRename = previews.length > 0 && previews.every(({ name }) => name.length > 0) && previews.some(({ chart, name }) => chart.name !== name);
  const error = notice?.error ? notice.message : null;

  return (
    <div data-chart-library className="mx-auto flex w-full max-w-6xl flex-col gap-6 px-4 pt-4 pb-24 sm:px-6 sm:pt-6 lg:px-8">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="ui-page-title flex items-center gap-3"><LibraryBigIcon aria-hidden="true" className="size-7 shrink-0 text-primary" />{copy.title}</h1>
          <p className="mt-2 text-sm text-muted-foreground">{copy.description}</p>
        </div>
        <Button variant="outline" size="touch" nativeButton={false} role="link" render={<Link href={buildLocalePath("/charts", locale)} />}>
          {copy.browse}
        </Button>
      </header>

      {notice ? (
        <div role={notice.error ? "alert" : "status"} className={cn("flex flex-wrap items-center gap-3 rounded-lg border px-3 py-2 text-sm", notice.error ? "border-destructive/40 text-destructive" : "border-primary/20 bg-primary/5")}>
          <span className="min-w-0 flex-1">{notice.message}</span>
          {undo && !notice.error ? (
            <Button variant="ghost" size="touch" disabled={working} onClick={() => void perform(async () => {
              await updateChartLibrary(undo);
              setUndo(null);
              setNotice({ message: copy.updated });
            }, copy.storageError)}>{copy.undo}</Button>
          ) : null}
        </div>
      ) : null}

      {rows === null ? <p role="status" className="text-sm text-muted-foreground">{copy.loading}</p>
        : rows.length === 0 ? (
          <section className="grid min-h-56 place-items-center rounded-xl border border-dashed border-border bg-card/60 p-6 text-center">
            <div className="space-y-3">
              <FolderOpenIcon aria-hidden="true" className="mx-auto size-8 text-muted-foreground" />
              <h2 className="text-lg font-semibold">{copy.emptyTitle}</h2>
              <p className="max-w-md text-sm text-muted-foreground">{copy.emptyHint}</p>
            </div>
          </section>
        ) : (
          <div className="grid min-w-0 gap-4 lg:grid-cols-[13rem_minmax(0,1fr)]">
            <nav aria-label={copy.groupList} className="flex min-w-0 gap-2 overflow-x-auto rounded-xl border border-border bg-card p-2 lg:flex-col lg:overflow-visible">
              {[[null, ordered.length] as const, ...groups].map(([group, count]) => (
                <Button key={group === null ? "all" : `group:${group}`} variant={effectiveFilter === group ? "secondary" : "ghost"} size="touch" aria-pressed={effectiveFilter === group}
                  onClick={() => { setFilter(group); setPage(0); }} className="shrink-0 justify-between gap-3 lg:whitespace-normal">
                  <span className="max-w-40 truncate">{group === null ? copy.all : group || copy.ungrouped}</span>
                  <span className="tabular-nums text-muted-foreground">{count}</span>
                </Button>
              ))}
            </nav>
            <section aria-label={copy.library} className="flex min-w-0 flex-col gap-3 rounded-xl border border-border bg-card p-3 sm:p-4">
              <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_auto]">
                <div className="relative">
                  <SearchIcon aria-hidden="true" className="pointer-events-none absolute left-3 top-3.5 size-4 text-muted-foreground" />
                  <Input type="search" className="h-11 pl-9" aria-label={copy.search} placeholder={copy.search} value={search} onChange={(event) => { setSearch(event.currentTarget.value); setPage(0); }} />
                </div>
                <select aria-label={copy.sort} value={sort} className={cn(FIELD_CLASS, "mt-0 h-11 w-full sm:w-auto")} onChange={(event) => { setSort(event.currentTarget.value as Sort); setPage(0); }}>
                  <option value="recent">{copy.newest}</option>
                  <option value="name">{copy.name}</option>
                  <option value="group">{copy.groupSort}</option>
                </select>
              </div>

              <div className="flex flex-wrap items-center gap-x-2 border-b border-border pb-2">
                <Button variant="ghost" size="touch" disabled={!matches.length} onClick={() => setSelected((previous) =>
                  new Set([...previous, ...matches.map((chart) => chart.id)]))}>{copy.selectVisible}</Button>
                <span className="ml-auto text-sm tabular-nums text-muted-foreground" aria-live="polite">{copy.selected} {selectedCharts.length}</span>
                {selectedCharts.length > 0 ? <Button variant="ghost" size="touch" onClick={() => setSelected(new Set())}>{copy.clear}</Button> : null}
              </div>
              {selectedCharts.length ? (
                <div className="flex flex-wrap items-center gap-2 rounded-lg bg-muted/60 p-2">
                  <Button size="touch" onClick={() => open("export")}><DownloadIcon data-icon="inline-start" />{copy.export}</Button>
                  <Button variant="outline" size="touch" onClick={() => open("rename")}><PencilIcon data-icon="inline-start" />{copy.rename}</Button>
                  <Button variant="outline" size="touch" onClick={() => open("group")}><FolderOpenIcon data-icon="inline-start" />{copy.move}</Button>
                  <Button variant="ghost" size="touch" onClick={() => open("remove")}><Trash2Icon data-icon="inline-start" />{copy.remove}</Button>
                </div>
              ) : null}

              {visible.length ? (
                <ul className="divide-y divide-border/70">
                  {visible.map((chart, index) => {
                    const entry = catalog?.[chart.id];
                    const title = entry ? formatEntryTitle(entry, locale) : chart.title;
                    const artist = entry ? formatEntryArtist(entry, locale) : "";
                    const inputId = `${chartInputPrefix}-${index}`;
                    const name = chart.name;
                    return (
                      <li key={chart.id} className="flex min-w-0 items-start gap-2 rounded-lg px-1 py-3 hover:bg-accent/60 sm:gap-3 sm:px-2">
                        <input id={inputId} type="checkbox" aria-label={name} checked={selected.has(chart.id)}
                          onChange={() => toggle(chart.id)} className="mt-4 size-4 shrink-0 cursor-pointer accent-primary" />
                        <div aria-hidden="true" className="size-12 shrink-0 overflow-hidden rounded-lg bg-muted sm:size-14">
                          {entry && (entry.media.cover_url || entry.media.cover_avif || entry.media.cover_webp) ? (
                            <EntryCover entry={entry} locale={locale} sizes="56px" className="size-full rounded-none" />
                          ) : <Music2Icon className="m-auto mt-3 size-5 text-muted-foreground" />}
                        </div>
                        <label htmlFor={inputId} className="block min-h-12 min-w-0 flex-1 cursor-pointer">
                            <span className="block text-sm font-semibold [overflow-wrap:anywhere]">{name}</span>
                            {artist || name !== title ? (
                              <span className="mt-0.5 block text-xs text-muted-foreground [overflow-wrap:anywhere]">
                                {[name !== title ? title : "", artist].filter(Boolean).join(" · ")}
                              </span>
                            ) : null}
                            <span className="mt-1.5 flex min-w-0 flex-wrap items-center gap-1 text-xs text-muted-foreground">
                              {entry?.cabinet ? <CabinetBadge cabinet={entry.cabinet} className="h-4 max-w-full object-contain" /> : null}
                              {entry?.version ? <span className="min-w-0 [overflow-wrap:anywhere]">{entry.version}</span> : null}
                              <span className="max-w-full truncate rounded bg-muted px-1.5 py-0.5" title={chart.group}>{chart.group || copy.ungrouped}</span>
                            </span>
                            {entry?.difficulties.length ? (
                              <span className="mt-1 flex flex-wrap gap-1">
                                {entry.difficulties.map((difficulty) => (
                                  <DifficultyPill key={difficulty.slot} difficulty={difficulty} className="px-1.5 py-0 text-[11px]" />
                                ))}
                              </span>
                            ) : null}
                        </label>
                        {entry ? (
                          <Link href={buildLocalePath(entry.href, locale)} aria-label={`${copy.details} · ${title}`}
                            className="grid size-10 shrink-0 place-items-center rounded-lg text-muted-foreground hover:bg-accent hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring">
                            <ChevronRightIcon aria-hidden="true" className="size-4" />
                          </Link>
                        ) : null}
                      </li>
                    );
                  })}
                </ul>
              ) : <p className="p-4 text-sm text-muted-foreground">{copy.noResults}</p>}
              {pageCount > 1 ? (
                <div className="flex items-center justify-center gap-2">
                  <Button size="touch" variant="outline" disabled={activePage === 0} onClick={() => setPage(activePage - 1)}>{copy.previous}</Button>
                  <span className="text-sm tabular-nums">{activePage + 1} / {pageCount}</span>
                  <Button size="touch" variant="outline" disabled={activePage + 1 >= pageCount} onClick={() => setPage(activePage + 1)}>{copy.nextPage}</Button>
                </div>
              ) : null}
            </section>
          </div>
        )}

      <dialog ref={dialog} onCancel={(event) => { event.preventDefault(); if (!working) setOperation(null); }}
        aria-labelledby={dialogTitleId}
        className="fixed inset-0 m-auto max-h-[min(80dvh,48rem)] w-[calc(100%-1.5rem)] max-w-xl overflow-y-auto rounded-2xl border border-border bg-card p-4 text-foreground shadow-2xl backdrop:bg-black/45 sm:p-6">
        {operation ? (
          <div className="grid min-w-0 gap-4">
            <div className="flex items-start justify-between gap-3">
              <h2 id={dialogTitleId} className="text-lg font-semibold">{heading}</h2>
              <span className="text-sm tabular-nums text-muted-foreground">{copy.selected} {selectedCharts.length}</span>
            </div>
            {operation === "rename" ? (
              <>
                <label className="text-sm">{copy.renameMode}
                  <select className={FIELD_CLASS} value={renameMode} onChange={(event) => setRenameMode(event.currentTarget.value as "template" | "replace")}>
                    <option value="template">{copy.template}</option>
                    <option value="replace">{copy.replace}</option>
                  </select>
                </label>
                {renameMode === "template" ? (
                  <label className="text-sm">{copy.template}<Input className="mt-1 h-11" value={template} onChange={(event) => setTemplate(event.currentTarget.value)} />
                    <span className="mt-1 block text-xs text-muted-foreground">{copy.tokens}</span>
                  </label>
                ) : (
                  <div className="grid gap-2 sm:grid-cols-2">
                    <label className="text-sm">{copy.find}<Input className="mt-1 h-11" value={find} onChange={(event) => setFind(event.currentTarget.value)} /></label>
                    <label className="text-sm">{copy.replacement}<Input className="mt-1 h-11" value={replacement} onChange={(event) => setReplacement(event.currentTarget.value)} /></label>
                  </div>
                )}
                <div role="region" aria-label={copy.preview} className="max-h-56 overflow-y-auto rounded-lg border border-border text-sm">
                  <table className="w-full table-fixed">
                    <thead className="sticky top-0 bg-muted text-left"><tr><th scope="col" className="p-2 font-medium">{copy.original}</th><th scope="col" className="p-2 font-medium">{copy.next}</th></tr></thead>
                    <tbody className="divide-y divide-border">{previews.map(({ chart, name }) =>
                      <tr key={chart.id}><td className="break-words p-2 text-muted-foreground">{chart.name}</td><td className="break-words p-2">{name || "—"}</td></tr>
                    )}</tbody>
                  </table>
                </div>
              </>
            ) : operation === "group" ? (
              <label className="text-sm">{copy.moveLabel}
                <Input autoComplete="off" list={groupsListId} className="mt-1 h-11" value={groupInput} onChange={(event) => setGroupInput(event.currentTarget.value)} />
                <datalist id={groupsListId}>{groups.filter(([group]) => group).map(([group]) => <option key={group} value={group} />)}</datalist>
                <span className="mt-1 block text-xs text-muted-foreground">{copy.emptyGroup}</span>
              </label>
            ) : operation === "export" ? (
              <>
                <label className="text-sm">{copy.exportName}<Input className="mt-1 h-11" value={exportName} onChange={(event) => setExportName(event.currentTarget.value)} /></label>
                <label className="text-sm">{copy.exportFormat}
                  <select className={FIELD_CLASS} value={format} onChange={(event) => setFormat(event.currentTarget.value as typeof format)}>
                    <option value="adx">.adx</option><option value="zip">.zip</option><option value="tar.gz">.tar.gz</option>
                  </select>
                </label>
                <p className="text-sm text-muted-foreground">{copy.exportHint}</p>
              </>
            ) : <p className="text-sm text-muted-foreground">{copy.confirmRemove}</p>}
            {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
            <div className="flex flex-wrap justify-end gap-2">
              <Button variant="ghost" size="touch" disabled={working} onClick={() => setOperation(null)}>{copy.cancel}</Button>
              <Button variant={operation === "remove" ? "destructive" : "default"} size="touch"
                disabled={working || !selectedCharts.length || (operation === "rename" && !validRename) || (operation === "export" && !exportName.trim())}
                onClick={() => void (operation === "export" ? exportSelection() : operation === "remove" ? deleteSelection() : applyChanges())}>
                {operation === "export" ? copy.prepare : operation === "remove" ? copy.remove : copy.apply}
              </Button>
            </div>
          </div>
        ) : null}
      </dialog>
    </div>
  );
}
