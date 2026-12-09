import { useQuery } from "@tanstack/react-query";
import { lazy, Suspense, type ReactNode } from "react";
import { useLocation } from "react-router";
import { deLocalizeHref } from "@/paraglide/runtime.js";
import { getRenderApi } from "../lib/browser";
import { ProfileObservationCapture } from "../lib/live-profile";
import { workspaceSection } from "../lib/site-navigation";
import { meQuery } from "../queries/me";
import { BackToTop } from "./back-to-top";
import { useDownloads } from "../downloads/provider";
import { useLibrarySelection } from "./library-selection";
import { LocaleSuggestion } from "./locale-suggestion";
import { RouteMotion } from "./motion-ui";
import { SiteFooter } from "./site-footer";
import { LoginHeader, MobileNavigation, SiteHeader } from "./site-header";
import { SiteNoticeBanner } from "./site-notice-status";
import { WorkspaceNavigation } from "./workspace-navigation";

const DownloadDock = lazy(() => import("./download-actions").then(module => ({ default: module.DownloadDock })));
const LibrarySelectionBar = lazy(() => import("./library-actions").then(module => ({ default: module.LibrarySelectionBar })));

function TransferDock() {
  const downloads = useDownloads();
  if (!downloads?.snapshot.jobs.length && !downloads?.snapshot.history.length) return null;
  return <Suspense fallback={null}><DownloadDock /></Suspense>;
}

function SelectionBar() {
  const selection = useLibrarySelection();
  return selection?.ids.length ? <Suspense fallback={null}><LibrarySelectionBar /></Suspense> : null;
}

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
            {path !== "/downloads" ? <SelectionBar /> : null}
            <RouteMotion>{children}</RouteMotion>
          </div>
        </div>
        <TransferDock />
        {isLogin ? null : <SiteFooter />}
      </div>
      {isLogin ? null : <><MobileNavigation /><BackToTop /></>}
    </div>
  );
}
