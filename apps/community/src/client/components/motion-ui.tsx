import { cn } from "@cloudflare/kumo";
import { CheckIcon } from "@phosphor-icons/react";
import { animate } from "motion/mini";
import { createElement, useEffect, useRef, type HTMLAttributes, type ReactNode } from "react";
import { useLocation } from "react-router";
import { Card } from "@/client/components/ui/card";
import { motionTiming } from "@/client/lib/motion-timing";
import { useMotionEnabled } from "./motion-preference";

function fadeIn(element: HTMLElement, from: number, durationMs: number, onComplete?: () => void) {
  return animate([element], { opacity: [from, 1] }, {
    duration: durationMs / 1000,
    ease: motionTiming.decelerate,
    onComplete: () => {
      // Motion commits the final value; let the stylesheet own opacity again.
      element.style.removeProperty("opacity");
      onComplete?.();
    },
  });
}

/** Animate the live node: no snapshots, stale private content or remounted forms. */
export function RouteMotion({ children }: { children: ReactNode }) {
  const { pathname, hash } = useLocation();
  const enabled = useMotionEnabled();
  const previous = useRef(pathname);
  const node = useRef<HTMLDivElement>(null);
  const animation = useRef<ReturnType<typeof fadeIn> | null>(null);
  useEffect(() => {
    const changed = previous.current !== pathname;
    previous.current = pathname;
    if (!changed && enabled && !hash) return;
    const interrupted = animation.current !== null;
    animation.current?.cancel();
    animation.current = null;
    if (!changed || !enabled || hash || interrupted || document.visibilityState === "hidden" || !node.current?.animate) return;
    const entry = fadeIn(node.current, 0.92, motionTiming.normal, () => {
      if (animation.current === entry) animation.current = null;
    });
    animation.current = entry;
  }, [enabled, hash, pathname]);
  useEffect(() => {
    const settle = () => {
      if (document.visibilityState !== "hidden") return;
      animation.current?.cancel();
      animation.current = null;
    };
    document.addEventListener("visibilitychange", settle);
    return () => { document.removeEventListener("visibilitychange", settle); animation.current?.cancel(); };
  }, []);
  return <div ref={node} className="min-w-0" data-community-motion="route">{children}</div>;
}

type SurfaceProps = HTMLAttributes<HTMLDivElement> & {
  as?: "div" | "article" | "section" | "li" | "aside" | "header" | "card";
  hover?: boolean;
  tone?: "content" | "title" | "feature" | "dock";
};

/** Filtering or scrolling never schedules a new entry. */
export function MotionSurface({ as = "div", hover = false, tone = "content", className, children, ...props }: SurfaceProps) {
  const attributes = {
    ...props,
    className: cn(className, hover && "community-motion-hover"),
    "data-community-motion": "surface",
    "data-motion-tone": tone,
  };
  return createElement(as === "card" ? Card : as, attributes, children);
}

export function MotionGroup({ as = "div", children, ...props }: HTMLAttributes<HTMLElement> & { as?: "div" | "ul" | "ol" }) {
  return createElement(as, props, children);
}

export function MotionSuccess() {
  const enabled = useMotionEnabled();
  const node = useRef<HTMLSpanElement>(null);
  const played = useRef(false);
  const animation = useRef<ReturnType<typeof fadeIn> | null>(null);
  useEffect(() => {
    if (!played.current && enabled && node.current?.animate) {
      animation.current = fadeIn(node.current, 0.65, motionTiming.fast, () => { animation.current = null; });
    }
    played.current = true;
    if (!enabled) { animation.current?.cancel(); animation.current = null; }
  }, [enabled]);
  useEffect(() => () => animation.current?.cancel(), []);
  return <span ref={node} className="inline-flex shrink-0 text-primary" aria-hidden="true"><CheckIcon size={16} data-slot="success-icon" /></span>;
}
