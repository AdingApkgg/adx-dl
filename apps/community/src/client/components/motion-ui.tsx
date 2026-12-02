import { Card } from "@astrodx/ui/components/card";
import { DrawnCheck, EASE_OUT, motion, motionPresets, motionTokens } from "@astrodx/ui/motion";
import { cn } from "@astrodx/ui/lib/utils";
import { CheckIcon } from "lucide-react";
import { createElement, useEffect, useRef, type HTMLAttributes, type ReactNode } from "react";
import { useLocation } from "react-router";
import { useMotionEnabled } from "./motion-preference";

const ROUTE_ENTRY = [{ opacity: 0.92 }, { opacity: 1 }];
const ROUTE_TIMING = { duration: motionTokens.duration.default, easing: `cubic-bezier(${EASE_OUT.join(",")})` };

/** Keep the live route mounted; a short opacity transition leaves scroll and controls in place. */
export function RouteMotion({ children }: { children: ReactNode }) {
  const { pathname, hash } = useLocation();
  const enabled = useMotionEnabled();
  const scope = useRef<HTMLDivElement>(null);
  const previous = useRef(pathname);
  const animation = useRef<Animation | null>(null);

  useEffect(() => {
    if (!enabled) {
      animation.current?.cancel();
      animation.current = null;
    }
  }, [enabled]);
  useEffect(() => () => { animation.current?.cancel(); }, []);
  useEffect(() => {
    if (previous.current === pathname) return;
    previous.current = pathname;

    const outgoing = animation.current;
    animation.current = null;
    const interrupted = outgoing?.playState === "running" || outgoing?.pending;
    outgoing?.cancel();
    // If the user moved on before the effect ended, show the new page at once.
    if (interrupted || !enabled || hash || !scope.current?.animate) return;
    animation.current = scope.current.animate(ROUTE_ENTRY, ROUTE_TIMING);
  }, [enabled, hash, pathname]);

  return <div ref={scope} className="min-w-0" data-community-motion="route">{children}</div>;
}

type SurfaceProps = HTMLAttributes<HTMLDivElement> & {
  as?: "div" | "article" | "section" | "li" | "aside" | "header" | "card";
  hover?: boolean;
  tone?: "content" | "title" | "feature" | "dock";
};

/** Surface state is CSS-owned. Filtering or scrolling never schedules a new entry. */
export function MotionSurface({ as = "div", hover = false, tone = "content", className, children, ...props }: SurfaceProps) {
  const attributes = {
    ...props,
    className: cn(className, hover && "community-motion-hover"),
    "data-community-motion": "surface",
    "data-motion-tone": tone,
  };
  return createElement(as === "card" ? Card : as, attributes, children);
}

/** The list stays semantic and leaves item identity to React's existing keys. */
export function MotionGroup({ as = "div", children, ...props }: HTMLAttributes<HTMLElement> & { as?: "div" | "ul" | "ol" }) {
  return createElement(as, props, children);
}

export function NavigationIndicator({ group }: { group: string }) {
  return <span aria-hidden="true" className="community-nav-indicator" data-motion-group={group}><span className="community-nav-spark" /></span>;
}

export function MotionSuccess() {
  const enabled = useMotionEnabled();
  return <span className="community-motion-success inline-flex shrink-0 text-primary" aria-hidden="true">
    {enabled ? <motion.span className="community-success-ripple" initial={{ scale: 0.9, opacity: 0.32 }}
      animate={{ scale: 1.3, opacity: 0 }}
      transition={{ duration: motionPresets.feedback.success.durationMs / 1000, ease: EASE_OUT }} /> : null}
    {!enabled ? <CheckIcon className="size-4" /> : <DrawnCheck size={16} withCircle={false} />}
  </span>;
}
