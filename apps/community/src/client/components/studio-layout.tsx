import { type KeyboardEvent, type PointerEvent, useEffect, useLayoutEffect, useRef, useState } from "react";
import { m } from "@/paraglide/messages.js";

const ratioKey = "inote.studio.editorWidth";
const gutter = 24;
const limit = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

function savedWidth() {
  try {
    const value = Number(localStorage.getItem(ratioKey));
    if (value >= 28 && value <= 72) return value;
  } catch { /* Storage is optional. */ }
  return 50;
}

// Use the space inside the site rail, not a device breakpoint. Clamping for a
// narrower window should never overwrite the user's preferred split.
export function useStudioLayout() {
  const workspace = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const [chromeHeight, setChromeHeight] = useState<number>();
  const [short, setShort] = useState(false);
  const [preferred, setPreferred] = useState(50);
  const [focus, setFocus] = useState(false);
  const [watch, setWatch] = useState(false);
  const [keyboardHeight, setKeyboardHeight] = useState(0);
  useLayoutEffect(() => {
    setPreferred(savedWidth());
    const node = workspace.current;
    if (!node || typeof ResizeObserver === "undefined") return;
    const update = () => setShort(window.innerHeight <= 512 && window.innerWidth < 1024);
    update();
    window.addEventListener("resize", update);
    setWidth(node.clientWidth);
    const observer = new ResizeObserver(([entry]) => setWidth(Math.floor(entry.contentRect.width)));
    observer.observe(node);
    return () => { observer.disconnect(); window.removeEventListener("resize", update); };
  }, []);

  // Language suggestions and notices can appear after hydration. Measure the
  // actual shell above the route, and any fixed navigation underneath it.
  useLayoutEffect(() => {
    const page = workspace.current?.closest<HTMLElement>(".community-layout");
    const shell = page?.closest(".community-shell");
    const nav = shell?.querySelector<HTMLElement>(".community-bottom-nav");
    if (!page || !shell || typeof ResizeObserver === "undefined") return;
    const measure = () => {
      const top = page.getBoundingClientRect().top + window.scrollY;
      const bottom = nav && getComputedStyle(nav).position === "fixed" ? nav.offsetHeight : 0;
      setChromeHeight(Math.ceil(top + bottom));
    };
    measure();
    const observer = new ResizeObserver(measure);
    if (nav) observer.observe(nav);
    if (page.parentElement) observer.observe(page.parentElement);
    window.addEventListener("resize", measure);
    return () => { observer.disconnect(); window.removeEventListener("resize", measure); };
  }, []);

  const compact = short || (width > 0 && width < 724);
  const min = Math.min(50, Math.max(28, Math.ceil(31200 / Math.max(1, width - gutter))));
  const max = 100 - min;
  const ratio = limit(preferred, min, max);
  useEffect(() => { if (!compact) setWatch(false); }, [compact]);

  // Mobile keyboards can shrink just the visual viewport. Keep the input and
  // controls together, without overriding pinch zoom or sheet/dialog focus.
  useEffect(() => {
    const viewport = window.visualViewport;
    if (!viewport || !compact) { setKeyboardHeight(0); return; }
    const update = () => {
      const typing = document.activeElement?.matches(".simai-code textarea");
      // Embedded browsers can resize the layout viewport as well.
      const reduced = window.innerHeight - viewport.height > 100 || (window.innerWidth < 568 && window.innerHeight <= 512);
      setKeyboardHeight(typing && viewport.scale === 1 && reduced ? Math.round(viewport.height) : 0);
    };
    update();
    viewport.addEventListener("resize", update);
    document.addEventListener("focusin", update);
    document.addEventListener("focusout", update);
    return () => {
      viewport.removeEventListener("resize", update);
      document.removeEventListener("focusin", update);
      document.removeEventListener("focusout", update);
    };
  }, [compact]);

  // A blur between touch down and click resizes the viewport, moving the
  // playback button away from the finger. Keep typing until the action fires.
  useEffect(() => {
    const node = workspace.current;
    if (!keyboardHeight || !node) return;
    const keepCaret = (event: MouseEvent) => {
      if (event.target instanceof Element && event.target.closest("button")) event.preventDefault();
    };
    node.addEventListener("mousedown", keepCaret);
    return () => node.removeEventListener("mousedown", keepCaret);
  }, [keyboardHeight]);

  function resize(value: number, commit = true) {
    const next = limit(Math.round(value * 10) / 10, min, max);
    setPreferred(next);
    if (commit) {
      try { localStorage.setItem(ratioKey, String(next)); }
      catch { /* Keep the in-memory preference. */ }
    }
  }

  return {
    workspace, ratio, min, max, resize, compact, measured: width > 0, chromeHeight,
    focus, setFocus, watch: compact && watch, setWatch,
    keyboardHeight: compact ? keyboardHeight : 0,
  };
}

type Layout = ReturnType<typeof useStudioLayout>;

export function StudioDivider({ layout, editorId }: { layout: Layout; editorId: string }) {
  const { ratio, min, max, resize } = layout;
  const drag = useRef<{ pointer: number; x: number; width: number; value: number } | null>(null);
  function move(event: PointerEvent<HTMLDivElement>, commit: boolean) {
    const start = drag.current;
    if (!start || start.pointer !== event.pointerId) return;
    resize(start.value + (event.clientX - start.x) * 100 / start.width, commit);
    if (commit) drag.current = null;
  }
  function key(event: KeyboardEvent) {
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    const step = event.shiftKey ? 10 : 2;
    const value = { ArrowLeft: ratio - step, ArrowRight: ratio + step, Home: min, End: max, Enter: 50 }[event.key];
    if (value === undefined) return;
    event.preventDefault();
    resize(value);
  }
  return <div className="simai-divider" role="separator" tabIndex={0} aria-orientation="vertical"
    aria-controls={editorId} aria-label={m.studio_split()} title={m.studio_split_hint()}
    aria-valuemin={min} aria-valuemax={max} aria-valuenow={ratio}
    aria-valuetext={m.studio_split_value({ left: String(ratio), right: String(Math.round((100 - ratio) * 10) / 10) })}
    onPointerDown={event => {
      const node = layout.workspace.current;
      if (!node || event.button !== 0 || !event.isPrimary || drag.current) return;
      event.currentTarget.setPointerCapture(event.pointerId);
      drag.current = { pointer: event.pointerId, x: event.clientX, width: node.clientWidth - gutter, value: ratio };
    }}
    onPointerMove={event => move(event, false)} onPointerUp={event => move(event, true)}
    onLostPointerCapture={() => { if (drag.current) { resize(drag.current.value, false); drag.current = null; } }}
    onKeyDown={key} onDoubleClick={() => resize(50)}><span /></div>;
}

export function StudioPresets({ layout }: { layout: Layout }) {
  const options = [
    [Math.min(64, layout.max), m.studio_wide_editor()], [50, m.studio_balance()],
    [Math.max(36, layout.min), m.studio_wide_player()],
  ] as const;
  return <div className="simai-presets" role="group" aria-label={m.studio_split()}>
    {options.map(([value, label], index) => <button type="button" key={label} title={label} aria-label={label}
      aria-pressed={layout.ratio === value} onClick={() => layout.resize(value)}>
      <svg viewBox="0 0 24 20" width="22" height="19" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.7">
        <rect x="1.5" y="2" width="21" height="16" rx="2.5" />
        <path d={`M${17 - index * 5} 2v16`} />
      </svg>
    </button>)}
  </div>;
}
