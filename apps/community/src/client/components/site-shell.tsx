import { useQuery } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { useLocation } from "react-router";
import { deLocalizeHref } from "@/paraglide/runtime.js";
import { getRenderApi } from "../lib/browser";
import { ProfileObservationCapture } from "../lib/live-profile";
import { workspaceSection } from "../lib/site-navigation";
import { meQuery } from "../queries/me";
import { BackToTop } from "./back-to-top";
import { DownloadDock } from "./download-actions";
import { LibrarySelectionBar } from "./library-actions";
import { LocaleSuggestion } from "./locale-suggestion";
import { RouteMotion } from "./motion-ui";
import { SiteFooter } from "./site-footer";
import { LoginHeader, MobileNavigation, SiteHeader } from "./site-header";
import { SiteNoticeBanner } from "./site-notice-status";
import { WorkspaceNavigation } from "./workspace-navigation";

const wideSections = ["/charts", "/discover", "/search", "/authors", "/tags", "/lists", "/dash", "/forum", "/room"];

export function SiteShell({ children }: { children: ReactNode }) {
  const path = deLocalizeHref(useLocation().pathname);
  const { data: me, isError: accountUnavailable } = useQuery(meQuery(getRenderApi()));
  const liveAccount = !accountUnavailable && me?.status === "active" ? me : null;
  const observationActor = liveAccount?.id ?? (me === null || me?.status === "pending_deletion" ? null : undefined);
  const isDashboard = path === "/dash" || path.startsWith("/dash/");
  const isLogin = path === "/login" || path === "/login/";
  const workspace = Boolean(workspaceSection(path) && me?.status === "active");
  const wide = workspace || path === "/" || wideSections.some(root => path === root || path.startsWith(`${root}/`));
  return (
    <div className={isDashboard ? "community-shell is-dashboard" : isLogin ? "community-shell is-login" : "community-shell"}>
      <ProfileObservationCapture actorId={observationActor} settings={liveAccount?.liveProfile} />
      {isLogin ? <LoginHeader /> : <SiteHeader compactRail={isDashboard} />}
      <div className="community-app-canvas">
        <LocaleSuggestion />
        <SiteNoticeBanner />
        <div className={`community-layout ${wide ? "is-wide" : ""} ${workspace ? "is-workspace" : ""}`}>
          {workspace ? <WorkspaceNavigation /> : null}
          <div id="main-content" tabIndex={-1} className="community-content">
            {path !== "/downloads" ? <LibrarySelectionBar /> : null}
            <RouteMotion>{children}</RouteMotion>
          </div>
        </div>
        <DownloadDock />
        {isLogin ? null : <SiteFooter />}
      </div>
      {isLogin ? null : <><MobileNavigation /><BackToTop /></>}
    </div>
  );
}
