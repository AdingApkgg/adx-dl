import { Button } from "@astrodx/ui/components/button";
import { Input } from "@astrodx/ui/components/input";
import { ChevronLeftIcon, ChevronRightIcon, FileIcon, MusicIcon } from "lucide-react";
import { Link, useLocation } from "react-router";
import { m } from "@/paraglide/messages.js";
import { localizeHref } from "@/paraglide/runtime.js";
import {
  type DashMediaItem,
  type DashMediaKind,
  dashMediaKinds,
  dashMediaNoteFilters,
  dashMediaSorts,
} from "@/shared/dash-media";
import { DashEmpty, DashError, DashFacts, DashFilter, DashFilterField, DashTag, DashViewHeading } from "../components/dash-ui";
import { dashBytes, dashDate, loadDash } from "../lib/dash";
import type { Route } from "./+types/dash-media";

export { headers, shouldRevalidate } from "../lib/dash";

export async function loader({ context, url }: Route.LoaderArgs) {
  const params = url.searchParams;
  const q = params.get("q")?.trim().slice(0, 160) ?? "";
  const kind = dashMediaKinds.find(value => value === params.get("kind"));
  const sort = dashMediaSorts.find(value => value === params.get("sort"));
  const notes = dashMediaNoteFilters.find(value => value === params.get("notes"));
  const pageParam = params.get("page") ?? "";
  const page = /^[1-9][0-9]{0,7}$/u.test(pageParam) ? Number(pageParam) : 1;
  const filters = { q, kind, sort, notes };
  return loadDash(context, url, async api => ({
    ...(await api.media({ ...filters, page: String(page) })),
    filters,
    page,
  }));
}

function kindLabel(kind: DashMediaKind) {
  return {
    "chart-file": m.dash_media_chart_file,
    preview: m.dash_media_preview,
    avatar: m.dash_media_avatar,
  }[kind]();
}

function MediaCard({ item, returnSearch }: { item: DashMediaItem; returnSearch: string }) {
  const image = item.mime?.startsWith("image/");
  const audio = item.kinds.includes("preview") && item.mime?.startsWith("audio/");
  const Icon = audio ? MusicIcon : FileIcon;
  return (
    <article className="dash-media-card">
      {image ? (
        <a className="dash-media-artwork" data-type="image" href={item.url} target="_blank" rel="noreferrer">
          <img src={item.url}
            alt={m.dash_media_open_preview({ name: item.name })} loading="lazy" decoding="async" />
        </a>
      ) : audio ? (
        <div className="dash-media-artwork" data-type="audio">
          <Icon className="size-5" aria-hidden="true" />
          {/* biome-ignore lint/a11y/useMediaCaption: This is instrumental preview audio. */}
          <audio controls preload="none" src={item.url} aria-label={item.name} />
        </div>
      ) : (
        <div className="dash-media-artwork" aria-hidden="true">
          <Icon className="size-6" />
        </div>
      )}
      <div className="dash-media-body">
        <h3 className="dash-record-title">
          <a href={item.url} target="_blank" rel="noreferrer" className="hover:underline">{item.name}</a>
        </h3>
        <div className="dash-record-tags">
          {item.kinds.map(kind => (
            <DashTag key={kind}>{kindLabel(kind)}</DashTag>
          ))}
          <span className="dash-record-meta tabular-nums">{dashBytes(item.size)}</span>
        </div>
        <Button asChild size="sm" variant="outline" className="justify-self-start">
          <Link to={localizeHref(`/dash/media/${item.key}`)} state={{ returnSearch }}>
            {m.dash_media_reference_count({ count: String(item.referenceCount) })}
          </Link>
        </Button>
        {item.note ? <p className="dash-note line-clamp-2 whitespace-pre-wrap text-sm">
          <span className="font-medium">{m.dash_media_note()} </span>{item.note}
        </p> : null}
        <details className="dash-disclosure border-t">
          <summary>{m.dash_media_details()}</summary>
          <DashFacts rows={[
            { label: m.dash_media_type(), value: item.mime ?? m.dash_unknown() },
            { label: m.dash_media_created_at(), value: dashDate(item.createdAt) },
            { label: m.dash_media_bucket(), value: item.bucket },
            { label: m.dash_media_object_key(), value: item.key },
            { label: "SHA-256", value: <code className="select-all">{item.sha256}</code> },
          ]} />
        </details>
      </div>
    </article>
  );
}

export default function DashMedia({ loaderData }: Route.ComponentProps) {
  const { filters, items, page, hasNext } = loaderData;
  const location = useLocation();
  const base = localizeHref("/dash/media");
  const filterKey = JSON.stringify(filters);
  const hasFilters = Boolean(filters.q || filters.kind || filters.notes || (filters.sort && filters.sort !== "recent"));
  function pageHref(next: number) {
    const params = new URLSearchParams(location.search);
    if (next === 1) params.delete("page");
    else params.set("page", String(next));
    return base + (params.size ? `?${params}` : "");
  }

  return (
    <section className="dash-view" aria-labelledby="dash-media-heading">
      <DashViewHeading title={m.dash_media_title()} description={m.dash_media_hint()}
        count={items.length} id="dash-media-heading" />
      <DashFilter key={filterKey} action={base} label={m.dash_media_search()}>
        <DashFilterField id="dash-media-q" label={m.dash_media_search()} search>
          <Input type="search" id="dash-media-q" name="q" defaultValue={filters.q} maxLength={160}
            placeholder={m.dash_media_search_hint()} className="min-h-11" />
        </DashFilterField>
        <DashFilterField id="dash-media-kind" label={m.dash_media_kind()}>
          <select id="dash-media-kind" name="kind" defaultValue={filters.kind ?? ""}>
            <option value="">{m.dash_media_all_kinds()}</option>
            {dashMediaKinds.map(kind => <option key={kind} value={kind}>{kindLabel(kind)}</option>)}
          </select>
        </DashFilterField>
        <DashFilterField id="dash-media-notes" label={m.dash_media_notes_filter()}>
          <select id="dash-media-notes" name="notes" defaultValue={filters.notes ?? ""}>
            <option value="">{m.discussion_all()}</option>
            <option value="present">{m.dash_media_notes_present()}</option>
            <option value="absent">{m.dash_media_notes_absent()}</option>
          </select>
        </DashFilterField>
        <DashFilterField id="dash-media-sort" label={m.dash_media_sort()}>
          <select id="dash-media-sort" name="sort" defaultValue={filters.sort ?? "recent"}>
            <option value="recent">{m.dash_media_sort_recent()}</option>
            <option value="references">{m.dash_media_sort_references()}</option>
            <option value="size">{m.dash_media_sort_size()}</option>
          </select>
        </DashFilterField>
        <div className="dash-filter-actions">
          <Button type="submit" className="min-h-11">{m.dash_media_apply()}</Button>
          {hasFilters ? <Button asChild variant="outline" className="min-h-11">
            <Link to={base}>{m.dash_media_reset()}</Link>
          </Button> : null}
        </div>
      </DashFilter>
      {items.length ? (
        <ul className="dash-card-grid dash-media-grid">
          {items.map(item => <li key={item.key} className="min-w-0"><MediaCard item={item} returnSearch={location.search} /></li>)}
        </ul>
      ) : <DashEmpty>{m.dash_media_empty()}</DashEmpty>}
      {page > 1 || hasNext ? (
        <nav aria-label={m.dash_pagination()} className="dash-pagination">
          {page > 1 ? <Button asChild variant="outline" className="min-h-11">
            <Link to={pageHref(page - 1)}><ChevronLeftIcon aria-hidden="true" />{m.chart_previous()}</Link>
          </Button> : null}
          <span className="text-sm text-muted-foreground">{m.dash_media_page({ page: String(page) })}</span>
          {hasNext ? <Button asChild variant="outline" className="min-h-11">
            <Link to={pageHref(page + 1)}>{m.chart_next()}<ChevronRightIcon aria-hidden="true" /></Link>
          </Button> : null}
        </nav>
      ) : null}
    </section>
  );
}

export function ErrorBoundary({ error }: Route.ErrorBoundaryProps) {
  return <DashError error={error} />;
}
