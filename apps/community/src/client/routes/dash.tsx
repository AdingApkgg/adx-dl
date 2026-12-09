import { Toolbar } from "@cloudflare/kumo";
import { Separator } from "@cloudflare/kumo/primitives/separator";
import { useQuery } from "@tanstack/react-query";
import { animate } from "motion/mini";
import { useLayoutEffect, useRef } from "react";
import { useMotionEnabled } from "../components/motion-preference";
import { getRenderApi } from "../lib/browser";
import { meQuery } from "../queries/me";
import { LayoutDashboardIcon, RefreshCwIcon } from "@/client/components/ui/icons";
import { Outlet, useRevalidator } from "react-router";
import { m } from "@/paraglide/messages.js";
import { DashboardNavigation } from "../components/dashboard-navigation";
import { DashError, DashTag } from "../components/dash-ui";
import { loadDash } from "../lib/dash";
import type { Route } from "./+types/dash";
export { headers, shouldRevalidate } from "../lib/dash";
export async function loader({ context, url }: Route.LoaderArgs) { return loadDash(context, url, api => api.access()); }
export function meta() { return [{ title: `${m.dash_title()} - ${m.site_name()}` }, { name: "robots", content: "noindex, nofollow" }]; }
function DashboardRefreshIcon({ refreshing }: { refreshing: boolean }) {
  const enabled = useMotionEnabled();
  const icon = useRef<SVGSVGElement>(null);
  useLayoutEffect(() => {
    const node = icon.current;
    if (!refreshing || !enabled || typeof node?.animate !== "function") return;
    const rotation = animate([node], { rotate: ["0turn", "1turn"] }, { duration: 1, ease: "linear", repeat: Infinity });
    return () => rotation.cancel();
  }, [enabled, refreshing]);
  return <RefreshCwIcon ref={icon} className="dash-refresh-icon" aria-hidden="true" />;
}

export default function Dash({ loaderData }: Route.ComponentProps) {
  const revalidator = useRevalidator(), { data: me } = useQuery(meQuery(getRenderApi()));
  if (me?.status !== "active" || !me.isAdmin || me.publicId !== loaderData.publicId) return null;
  const refreshing = revalidator.state === "loading";
  return <main className="community-admin-page">
    <header className="dash-masthead">
      <h1 id="community-dash-title" className="dash-masthead-title">
        <LayoutDashboardIcon aria-hidden="true" />
        {m.dash_title()}
      </h1>
      <Toolbar aria-labelledby="community-dash-title" className="dash-masthead-actions">
        <DashTag>{m.dash_admin_identity({ id: loaderData.publicId })}</DashTag>
        <Separator orientation="vertical" className="h-5 border-l" />
        <Toolbar.Button type="button" disabled={refreshing}
          icon={<DashboardRefreshIcon refreshing={refreshing} />}
          onClick={() => { void revalidator.revalidate(); }}>
          {refreshing ? m.dash_refreshing() : m.dash_refresh()}
        </Toolbar.Button>
      </Toolbar>
    </header>
    <div className="dash-workspace">
      <DashboardNavigation />
      <div className="community-dash-content" aria-busy={refreshing}><Outlet /></div>
    </div>
  </main>;
}
export function ErrorBoundary({ error }: Route.ErrorBoundaryProps) { return <DashError error={error} />; }
