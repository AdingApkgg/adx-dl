import { ProgressBar } from "@fluentui/react-components";
import { motionTokens } from "@fluentui/react-motion";
import { createContext, type ReactNode, useContext, useEffect, useRef, useState } from "react";
import { type Path, useLocation, useNavigation, useResolvedPath } from "react-router";
import { m } from "@/paraglide/messages.js";
import { useNavigationTiming } from "../lib/navigation-timing";
import { usePublicNavigationPrefetch } from "../lib/public-prefetch";
import { useMotionEnabled } from "./motion-preference";

const PendingRoute = createContext<Pick<Path, "pathname" | "search"> | null>(null);

export function useRoutePending(to: string) {
  const pending = useContext(PendingRoute);
  const destination = useResolvedPath(to);
  return pending !== null && pending.pathname === destination.pathname && pending.search === destination.search;
}

/** Keep the previous page mounted while a loader runs; never cache private page labels here. */
export function RouteFeedback({ children }: { children?: ReactNode }) {
  useNavigationTiming();
  usePublicNavigationPrefetch();
  const navigation = useNavigation(), location = useLocation(), pending = navigation.state !== "idle";
  const [visible, setVisible] = useState(false);
  const previousPath = useRef(location.pathname);
  const motionEnabled = useMotionEnabled();
  useEffect(() => {
    if (!pending) { setVisible(false); return; }
    const timer = setTimeout(() => setVisible(true), motionTokens.durationNormal);
    return () => clearTimeout(timer);
  }, [pending]);
  useEffect(() => {
    if (pending) return;
    const changed = previousPath.current !== location.pathname;
    previousPath.current = location.pathname;
    if (!changed || location.hash) return;
    const focusAtCommit = document.activeElement, hashAtCommit = window.location.hash;
    let cancelled = false;
    const frame = requestAnimationFrame(() => {
      if (cancelled) return;
      // Explicit focus/input or a native hash can change before the router's next effect.
      const active = document.activeElement;
      if (active !== focusAtCommit || window.location.hash !== hashAtCommit || active?.matches('input,textarea,select,[contenteditable]:not([contenteditable="false"])')) return;
      // A global settings sheet can stay open during Back. Its focus trap owns focus.
      if (document.querySelector('[role="dialog"]:not([data-state="closed"]),[role="alertdialog"]:not([data-state="closed"]),dialog[open]')) return;
      document.getElementById("main-content")?.focus({ preventScroll: true });
    });
    return () => {
      cancelled = true;
      cancelAnimationFrame(frame);
    };
  }, [pending, location.pathname, location.hash]);
  const showProgress = pending && visible;
  return <PendingRoute value={pending ? navigation.location ?? null : null}>
    <p role="status" className="sr-only" aria-atomic="true">{showProgress ? m.ui_route_loading() : ""}</p>
    {showProgress ? <ProgressBar
      aria-label={m.ui_route_loading()}
      className="community-route-progress"
      data-motion-active={String(motionEnabled)}
      indeterminateMotion={motionEnabled ? undefined : null}
      shape="square"
    /> : null}
    {children}
  </PendingRoute>;
}
