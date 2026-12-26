import { Alert } from "@/client/components/ui/alert";
import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router";
import { m } from "@/paraglide/messages.js";
import { localizeHref } from "@/paraglide/runtime.js";
import { getRenderApi } from "../lib/browser";
import { useHydrated } from "../lib/use-hydrated";
import { fieldValue } from "../author/studio-document";
import { localDraftsQuery } from "../queries/local-drafts";
import { meQuery } from "../queries/me";
import { textLinkClass } from "./page-title";
import { LoadingState } from "./ui-states";

export function LocalDraftList({ actor }: { actor: string }) {
  const hydrated = useHydrated();
  const { data: me } = useQuery(meQuery(getRenderApi()));
  const allowed = me?.id === actor && me.status === "active";
  const drafts = useQuery({ ...localDraftsQuery(actor), enabled: allowed && hydrated });
  if (!allowed) return null;
  return <section aria-label={m.local_chart_drafts()} className="community-panel space-y-3">
    <h2 className="community-section-title">{m.local_chart_drafts()}</h2>
    {drafts.error ? <Alert role="alert" variant="destructive">{m.local_chart_draft_storage_error()}</Alert> : null}
    {!hydrated || drafts.isPending ? <LoadingState label={m.ui_route_loading()} framed={false} /> : null}
    {drafts.data?.length === 0 ? <p className="text-base text-muted-foreground">{m.local_chart_drafts_empty()}</p> : null}
    {drafts.data?.length ? <ul className="space-y-2">{drafts.data.map(draft => <li key={draft.id} className="space-y-1 break-words">
      <Link className={textLinkClass} to={localizeHref(`/me/charts/new?draft=${draft.id}`)}>{draft.studio
        ? fieldValue(draft.studio.source, "title").trim() || draft.fields.title.trim() || m.studio_untitled()
        : draft.fields.title.trim() || draft.file?.name || m.chart_new()}</Link>
      {draft.studio ? <span className="ml-2 text-sm text-muted-foreground">{m.studio_open()} · {new Date(draft.updatedAt).toLocaleString()}</span> : null}
      {draft.submitted ? <p className="text-base text-muted-foreground">{m.local_chart_draft_publish_retry()}</p> : null}
    </li>)}</ul> : null}
  </section>;
}
