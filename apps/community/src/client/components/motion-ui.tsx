import { mergeClasses } from "@fluentui/react-components";
import { Checkmark16Regular } from "@fluentui/react-icons";
import { createPresenceComponent, motionTokens } from "@fluentui/react-motion";
import { createElement, useEffect, useRef, useState, type HTMLAttributes, type ReactNode } from "react";
import { useLocation } from "react-router";
import { Card } from "@/client/components/ui/card";
import { useMotionEnabled } from "./motion-preference";

const RouteFade = createPresenceComponent<{ play: boolean }>(({ play }) => {
  // The site preference has already resolved the OS setting and the user's override.
  const fade = play ? [{
    keyframes: [{ opacity: 0.92 }, { opacity: 1 }],
    duration: motionTokens.durationNormal,
    easing: motionTokens.curveDecelerateMin,
    reducedMotion: {},
  }] : [];
  return { enter: fade, exit: fade };
});

const SuccessFade = createPresenceComponent({
  enter: {
    keyframes: [{ opacity: 0.65 }, { opacity: 1 }],
    duration: motionTokens.durationFast,
    easing: motionTokens.curveDecelerateMin,
    reducedMotion: {},
  },
  exit: [],
});

/** Keep the live route mounted; a short opacity transition leaves scroll and controls in place. */
export function RouteMotion({ children }: { children: ReactNode }) {
  const { pathname, hash } = useLocation();
  const enabled = useMotionEnabled();
  const previous = useRef(pathname);
  const running = useRef(false);
  const [transition, setTransition] = useState({ phase: false, play: false });
  useEffect(() => {
    const changed = previous.current !== pathname;
    previous.current = pathname;
    if (!changed && enabled) return;

    const play = changed && enabled && !hash && !running.current;
    if (!play && !running.current) return;
    running.current = play;
    // Fluent cancels the previous phase. An interruption settles without a new fade.
    setTransition(current => ({ phase: !current.phase, play }));
  }, [enabled, hash, pathname]);

  // Both phases keep the same visible DOM. They only trigger or clear its animation.
  return <RouteFade visible={transition.phase} play={transition.play} onMotionFinish={() => { running.current = false; }}>
    <div className="min-w-0" data-community-motion="route">{children}</div>
  </RouteFade>;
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
    className: mergeClasses(className, hover && "community-motion-hover"),
    "data-community-motion": "surface",
    "data-motion-tone": tone,
  };
  return createElement(as === "card" ? Card : as, attributes, children);
}

/** The list stays semantic and leaves item identity to React's existing keys. */
export function MotionGroup({ as = "div", children, ...props }: HTMLAttributes<HTMLElement> & { as?: "div" | "ul" | "ol" }) {
  return createElement(as, props, children);
}

export function MotionSuccess() {
  const enabled = useMotionEnabled();
  const [animateOnMount, setAnimateOnMount] = useState(enabled);
  useEffect(() => {
    if (!enabled) setAnimateOnMount(false);
  }, [enabled]);
  return <SuccessFade appear visible={enabled && animateOnMount}>
    <span className="inline-flex shrink-0 text-primary" aria-hidden="true">
      <Checkmark16Regular data-slot="success-icon" />
    </span>
  </SuccessFade>;
}
