import { useQuery } from "@tanstack/react-query";
import { getRenderApi } from "../lib/browser";
import { meQuery } from "../queries/me";
import { Button } from "@astrodx/ui/components/button";
import { RefreshCwIcon, ShieldCheckIcon } from "lucide-react";
import { Outlet, useRevalidator } from "react-router";
import { m } from "@/paraglide/messages.js";
import { DashboardNavigation } from "../components/dashboard-navigation";
import { PageTitle } from "../components/page-title";
import { DashError, DashTag } from "../components/dash-ui";
import { loadDash } from "../lib/dash";
import type { Route } from "./+types/dash";
export { headers, shouldRevalidate } from "../lib/dash";
export async function loader({ context, url }: Route.LoaderArgs) { return loadDash(context, url, api => api.access()); }
export function meta() { return [{ title: `${m.dash_title()} - ${m.site_name()}` }, { name: "robots", content: "noindex, nofollow" }]; }
export default function Dash({ loaderData }: Route.ComponentProps) {
  const revalidator = useRevalidator(), { data: me } = useQuery(meQuery(getRenderApi()));
  if (!me || me.status !== "active" || !me.isAdmin || me.publicId !== loaderData.publicId) return null;
  const refreshing = revalidator.state === "loading";
  return <main className="community-admin-page">
    <header className="dash-masthead">
      <div className="dash-masthead-identity">
        <span className="dash-masthead-icon" aria-hidden="true"><ShieldCheckIcon className="size-5" /></span>
        <PageTitle description={m.ui_admin_intro()}>{m.dash_title()}</PageTitle>
      </div>
      <div className="dash-masthead-actions">
        <DashTag>{m.dash_admin_identity({ id: loaderData.publicId })}</DashTag>
        <Button type="button" className="min-h-11" variant="outline" disabled={refreshing}
          onClick={() => { void revalidator.revalidate(); }}>
          <RefreshCwIcon className={refreshing ? "motion-safe:animate-spin" : undefined} aria-hidden="true" />
          {refreshing ? m.dash_refreshing() : m.dash_refresh()}
        </Button>
      </div>
    </header>
    <div className="community-dash-grid">
      <DashboardNavigation />
      <div className="community-dash-content" aria-busy={refreshing}><Outlet /></div>
    </div>
  </main>;
}
export function ErrorBoundary({ error }: Route.ErrorBoundaryProps) { return <DashError error={error} />; }
