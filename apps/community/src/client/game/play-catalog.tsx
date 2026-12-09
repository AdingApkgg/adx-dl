import { useQuery } from "@tanstack/react-query";
import { type FormEvent, useId, useState } from "react";
import { Link, useNavigate } from "react-router";
import { publicDifficultyName } from "@/client/components/public-chart-card";
import { Button } from "@/client/components/ui/button";
import { Select } from "@/client/components/ui/form-controls";
import { Input } from "@/client/components/ui/input";
import { getBrowserApi } from "@/client/lib/browser";
import { publicChartsApi } from "@/client/queries/public-charts";
import { m } from "@/paraglide/messages.js";
import { localizeHref } from "@/paraglide/runtime.js";
import { publicChartSearchParams } from "@/shared/public-chart-search";
import {
  fetchPlayCatalogPage, parsePlayCatalogFilters, pickPlayCatalogSong, PLAY_CATALOG_DIFFICULTIES, PLAY_CATALOG_SORTS,
  type PlayCatalogFilters, type PlayCatalogSong,
} from "./play-catalog-data";
import { MAX_PLAY_SET_ITEMS, type PlaySetItem, playSetHref, samePlaySetScope } from "./play-set";
import { commitPlaySet, usePlaySet } from "./play-set-session";
import styles from "./play-set.module.css";

type CatalogProps = { actorId: string | null; current?: PlaySetItem | null };
type SetAccess = ReturnType<typeof usePlaySet>;
const initialFilters: PlayCatalogFilters = { q: "", sort: "updated" };
const sortCopy = {
  relevance: m.discovery_relevance,
  updated: m.public_charts_sort_updated,
  published: m.public_charts_sort_published,
  collected: m.discovery_collected,
  title: m.discovery_name_sort,
};

function CatalogRow({ song, current, draft, onAdd }: {
  song: PlayCatalogSong;
  current: CatalogProps["current"];
  draft: SetAccess;
  onAdd: (item: PlaySetItem) => void;
}) {
  const initial = song.slots.find(slot => samePlaySetScope(current, slot.item)) ?? song.slots[0];
  const [selected, setSelected] = useState(initial.item.difficulty);
  const { item } = song.slots.find(slot => slot.item.difficulty === selected) ?? initial;
  const queued = draft.status === "ready" && draft.state.queue.some(entry => samePlaySetScope(entry, item));
  const canAdd = draft.status === "ready" && !draft.state.challenge && draft.state.queue.length < MAX_PLAY_SET_ITEMS && !queued;
  return <li className={styles.row}>
    <div className={styles.rowText}>
      <h3>{song.chart.title}</h3>
      {song.chart.artist && <p>{song.chart.artist}</p>}
    </div>
    <div className={styles.actions}>
      <Select aria-label={m.play_catalog_song_difficulty({ title: item.title })} className={styles.slot} value={item.difficulty}
        onChange={event => {
          const difficulty = PLAY_CATALOG_DIFFICULTIES.find(slot => String(slot) === event.currentTarget.value);
          if (difficulty) setSelected(difficulty);
        }}>
        {song.slots.map(({ item: slot, row }) => <option key={slot.difficulty} value={slot.difficulty}>
          {[publicDifficultyName(slot.difficulty), row.level].filter(Boolean).join(" · ")}
        </option>)}
      </Select>
      <Button asChild variant="outline"><Link to={localizeHref(playSetHref(item))}>
        {samePlaySetScope(current, item) ? m.play_catalog_current() : m.play_catalog_open()}
      </Link></Button>
      <Button type="button" variant="secondary" disabled={!canAdd} onClick={() => onAdd(item)}>
        {queued ? m.play_set_added() : m.play_set_add()}
      </Button>
    </div>
  </li>;
}

/** Public catalog only; the surrounding scene owns the route and viewer. */
export function PlayCatalog(props: CatalogProps) {
  return <Catalog key={JSON.stringify(props.actorId)} {...props} />;
}

function Catalog({ actorId, current }: CatalogProps) {
  const id = useId();
  const navigate = useNavigate();
  const draft = usePlaySet(actorId);
  const [filters, setFilters] = useState(initialFilters);
  const [history, setHistory] = useState<string[]>([]);
  const cursor = history.at(-1);
  const [invalid, setInvalid] = useState(false);
  const [storageError, setStorageError] = useState(false);
  const query = useQuery({
    queryKey: ["play-catalog", filters, cursor],
    queryFn: ({ signal }) => fetchPlayCatalogPage(publicChartsApi(getBrowserApi()).list, filters, cursor,
      AbortSignal.any([signal, AbortSignal.timeout(12_000)])),
    retry: false, staleTime: 30_000, refetchOnWindowFocus: false,
  });

  function apply(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const sort = PLAY_CATALOG_SORTS.find(item => item === form.get("sort")) ?? initialFilters.sort;
    const difficulty = PLAY_CATALOG_DIFFICULTIES.find(slot => String(slot) === form.get("difficulty"));
    try {
      const parsed = parsePlayCatalogFilters({ q: String(form.get("q") ?? ""), sort, difficulty });
      setFilters({ q: parsed.q, sort: parsed.sort, difficulty: parsed.difficulty });
      setHistory([]);
      setInvalid(false);
    } catch { setInvalid(true); }
  }

  const songs = query.data?.songs ?? [];
  const next = query.data?.nextCursor;
  const portalQuery = publicChartSearchParams(parsePlayCatalogFilters(filters));
  const portal = localizeHref(`/charts?${portalQuery}`);
  const draftHint = draft.status === "unavailable" || storageError ? m.play_set_storage_error()
    : draft.status === "ready" && draft.state.challenge ? m.play_set_locked()
      : draft.status === "ready" && draft.state.queue.length >= MAX_PLAY_SET_ITEMS ? m.play_set_full({ max: String(MAX_PLAY_SET_ITEMS) }) : null;

  return <section className={styles.section} aria-labelledby={`${id}-title`}>
    <h2 id={`${id}-title`}>{m.play_catalog_title()}</h2>
    <p className={styles.description}>{m.play_catalog_hint()}</p>
    <form role="search" aria-label={m.play_catalog_title()} className={styles.form} onSubmit={apply}>
      <label className={`${styles.field} ${styles.search}`}>
        {m.public_charts_search()}
        <Input name="q" type="search" maxLength={240} placeholder={m.discovery_search_hint()} />
      </label>
      <label className={styles.field}>
        {m.chart_difficulties()}
        <Select name="difficulty"><option value="">{m.public_charts_all_difficulties()}</option>
          {PLAY_CATALOG_DIFFICULTIES.map(slot => <option key={slot} value={slot}>{publicDifficultyName(slot)}</option>)}
        </Select>
      </label>
      <label className={styles.field}>
        {m.public_charts_sort()}
        <Select name="sort" defaultValue={initialFilters.sort}>{PLAY_CATALOG_SORTS.map(sort => <option key={sort} value={sort}>{sortCopy[sort]()}</option>)}</Select>
      </label>
      <Button type="submit">{m.play_catalog_apply()}</Button>
    </form>
    {invalid && <p role="alert">{m.discovery_filters_invalid()}</p>}
    <div className={styles.actions}>
      <Button type="button" variant="outline" disabled={!songs.length || query.isError} onClick={() => {
        const item = pickPlayCatalogSong(songs)?.slots[0].item;
        if (item) void navigate(localizeHref(playSetHref(item)));
      }}>{m.play_catalog_random()}</Button>
      <Button asChild variant="ghost"><Link to={portal}>{m.play_catalog_portal()}</Link></Button>
    </div>
    {draftHint && <p role={draft.status === "unavailable" || storageError ? "alert" : "status"}>{draftHint}</p>}
    {query.isPending ? <p role="status">{m.play_catalog_loading()}</p> : query.isError ? <div className={styles.actions}>
      <p role="alert">{m.play_catalog_error()}</p>
      <Button type="button" variant="outline" onClick={() => void query.refetch()}>{m.author_retry()}</Button>
    </div> : songs.length ? <ul className={styles.catalogList}>
      {songs.map(song => <CatalogRow key={`${song.chart.publicId}/${song.chart.versionId}/${filters.difficulty ?? "all"}`}
        song={song} current={current} draft={draft} onAdd={item => {
          const changed = commitPlaySet(actorId, { type: "add", item });
          setStorageError(changed.status === "unavailable");
        }} />)}
    </ul> : <p role="status">{next ? m.play_catalog_empty_page() : m.play_catalog_empty()}</p>}
    {(history.length > 0 || next) && <nav className={styles.pager} aria-label={m.public_charts_pagination()}>
      {history.length > 0 && <Button type="button" variant="outline" onClick={() => setHistory(value => value.slice(0, -1))}>{m.chart_previous()}</Button>}
      {next && !history.includes(next) && <Button type="button" variant="outline" onClick={() => setHistory(value => [...value, next])}>{m.chart_next()}</Button>}
    </nav>}
  </section>;
}
