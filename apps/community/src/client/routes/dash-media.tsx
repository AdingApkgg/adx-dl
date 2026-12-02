import { Button } from "@astrodx/ui/components/button";
import { Input } from "@astrodx/ui/components/input";
import { FileIcon, MusicIcon } from "lucide-react";
import { Form, Link, useLocation } from "react-router";
import { m } from "@/paraglide/messages.js";
import { localizeHref } from "@/paraglide/runtime.js";
import {
  type DashMediaItem,
  type DashMediaKind,
  dashMediaKinds,
  dashMediaNoteFilters,
  dashMediaSorts,
} from "@/shared/dash-media";
import { DashEmpty, DashError, DashFacts, DashViewHeading } from "../components/dash-ui";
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
    <article className="h-full min-w-0 overflow-hidden rounded-xl border bg-card">
      {image ? (
        <a className="block bg-muted/50" href={item.url} target="_blank" rel="noreferrer">
          <img className="aspect-video w-full object-contain" src={item.url}
            alt={m.dash_media_open_preview({ name: item.name })} loading="lazy" decoding="async" />
        </a>
      ) : audio ? (
        <div className="grid aspect-video place-items-center gap-2 bg-muted/50 p-4 text-muted-foreground">
          <Icon className="size-8" aria-hidden="true" />
          {/* biome-ignore lint/a11y/useMediaCaption: This is instrumental preview audio. */}
          <audio className="w-full" controls preload="none" src={item.url} aria-label={item.name} />
        </div>
      ) : (
        <div className="grid aspect-video place-items-center bg-muted/50 text-muted-foreground" aria-hidden="true">
          <Icon className="size-9" />
        </div>
      )}
      <div className="space-y-3 p-4">
        <div className="flex flex-wrap items-center gap-2 text-xs">
          {item.kinds.map(kind => (
            <span key={kind} className="rounded-md bg-muted px-2 py-1">{kindLabel(kind)}</span>
          ))}
          <span className="text-muted-foreground">{dashBytes(item.size)}</span>
        </div>
        <h3 className="break-all text-sm font-semibold">
          <a href={item.url} target="_blank" rel="noreferrer" className="hover:underline">{item.name}</a>
        </h3>
        <Button asChild size="sm" variant="outline">
          <Link to={localizeHref(`/dash/media/${item.key}`)} state={{ returnSearch }}>
            {m.dash_media_reference_count({ count: String(item.referenceCount) })}
          </Link>
        </Button>
        {item.note ? <p className="line-clamp-2 whitespace-pre-wrap break-words rounded-md bg-muted px-2.5 py-1.5 text-sm">
          <span className="font-medium">{m.dash_media_note()} </span>{item.note}
        </p> : null}
        <details className="border-t pt-2">
          <summary className="cursor-pointer rounded-sm py-2 text-sm">{m.dash_media_details()}</summary>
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
    <section className="space-y-4" aria-labelledby="dash-media-heading">
      <DashViewHeading title={m.dash_media_title()} description={m.dash_media_hint()}
        count={items.length} id="dash-media-heading" />
      <Form key={filterKey} action={base} method="get" role="search"
        className="grid items-end gap-3 rounded-xl border p-4 sm:grid-cols-2 xl:grid-cols-[minmax(0,1fr)_auto_auto_auto]">
        <label className="grid min-w-0 gap-2 text-sm font-medium">
          {m.dash_media_search()}
          <Input type="search" name="q" defaultValue={filters.q} maxLength={160}
            placeholder={m.dash_media_search_hint()} className="min-h-11" />
        </label>
        <label className="grid gap-2 text-sm font-medium">{m.dash_media_notes_filter()}
          <select name="notes" defaultValue={filters.notes ?? ""} className="min-h-11 rounded-md border bg-background px-3">
            <option value="">{m.discussion_all()}</option>
            <option value="present">{m.dash_media_notes_present()}</option>
            <option value="absent">{m.dash_media_notes_absent()}</option>
          </select>
        </label>
        <label className="grid gap-2 text-sm font-medium">{m.dash_media_sort()}
          <select name="sort" defaultValue={filters.sort ?? "recent"} className="min-h-11 rounded-md border bg-background px-3">
            <option value="recent">{m.dash_media_sort_recent()}</option>
            <option value="references">{m.dash_media_sort_references()}</option>
            <option value="size">{m.dash_media_sort_size()}</option>
          </select>
        </label>
        <label className="grid gap-2 text-sm font-medium">
          {m.dash_media_kind()}
          <select name="kind" defaultValue={filters.kind ?? ""}
            className="min-h-11 rounded-md border bg-background px-3">
            <option value="">{m.dash_media_all_kinds()}</option>
            {dashMediaKinds.map(kind => <option key={kind} value={kind}>{kindLabel(kind)}</option>)}
          </select>
        </label>
        <div className="flex flex-wrap gap-2 sm:col-span-2 sm:justify-end xl:col-span-4">
          <Button type="submit" className="min-h-11">{m.dash_media_apply()}</Button>
          {hasFilters ? <Button asChild variant="outline" className="min-h-11">
            <Link to={base}>{m.dash_media_reset()}</Link>
          </Button> : null}
        </div>
      </Form>
      {items.length ? (
        <ul className="grid min-w-0 list-none gap-4 p-0 sm:grid-cols-2 xl:grid-cols-3">
          {items.map(item => <li key={item.key} className="min-w-0"><MediaCard item={item} returnSearch={location.search} /></li>)}
        </ul>
      ) : <DashEmpty>{m.dash_media_empty()}</DashEmpty>}
      {page > 1 || hasNext ? (
        <nav aria-label={m.dash_pagination()} className="flex flex-wrap items-center gap-3">
          {page > 1 ? <Button asChild variant="outline" className="min-h-11">
            <Link to={pageHref(page - 1)}>{m.chart_previous()}</Link>
          </Button> : null}
          <span className="text-sm text-muted-foreground">{m.dash_media_page({ page: String(page) })}</span>
          {hasNext ? <Button asChild variant="outline" className="min-h-11">
            <Link to={pageHref(page + 1)}>{m.chart_next()}</Link>
          </Button> : null}
        </nav>
      ) : null}
    </section>
  );
}

export function ErrorBoundary({ error }: Route.ErrorBoundaryProps) {
  return <DashError error={error} />;
}
