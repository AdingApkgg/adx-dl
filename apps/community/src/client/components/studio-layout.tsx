import { type KeyboardEvent, type PointerEvent, useEffect, useLayoutEffect, useRef, useState } from "react";
import { m } from "@/paraglide/messages.js";

const widthKey = "inote.studio.editorWidth";
const heightKey = "inote.studio.previewHeight";
const landscapeKey = "inote.studio.landscapePreviewWidth";
const gutter = 24;
const phoneGrip = 32;
const limit = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));
const tenth = (value: number) => Math.round(value * 10) / 10;

// A smaller viewport can constrain either split. Only a deliberate adjustment
// replaces the preference, never a resize, a cancelled drag or a mode change.
function useSplit(key: string, initial: number, min: number, max: number, span: number) {
  const [preferred, setPreferred] = useState<number | null>(null);
  const [draft, setDraft] = useState<number | null>(null);
  useLayoutEffect(() => {
    try {
      const value = Number(localStorage.getItem(key));
      const valid = key === widthKey ? value >= 28 && value <= 72 : value > 0 && value < 100;
      if (valid) setPreferred(tenth(value));
    } catch { /* Storage is optional. */ }
  }, [key]);

  function resize(value: number | null, commit = true) {
    const next = value === null ? null : limit(tenth(value), min, max);
    if (!commit) { setDraft(next); return; }
    setDraft(null);
    setPreferred(next);
    try {
      if (next === null) localStorage.removeItem(key);
      else localStorage.setItem(key, String(next));
    } catch { /* Keep the in-memory preference. */ }
  }

  return { ratio: limit(draft ?? preferred ?? initial, min, max), min, max, resize, span, setDraft, dragging: draft !== null };
}

// Keep the drag axis in sync with the short landscape rules in simai-studio.css.
// A keyboard shrinking a narrow portrait viewport must keep vertical dragging.
function phoneViewport() {
  if (window.innerHeight > 512 || window.innerWidth >= 1024) return "regular";
  return window.innerWidth >= 568 ? "landscape" : "short";
}

// Use the space inside the site rail, not a device breakpoint. Clamping for a
// narrower window should never overwrite the user's preferred split.
export function useStudioLayout() {
  const workspace = useRef<HTMLDivElement>(null);
  const [{ width, height }, setSize] = useState({ width: 0, height: 0 });
  const [chromeHeight, setChromeHeight] = useState<number>();
  const [viewport, setViewport] = useState<ReturnType<typeof phoneViewport>>("regular");
  const [focus, setFocus] = useState(false);
  const [watch, setWatch] = useState(false);
  const [keyboardHeight, setKeyboardHeight] = useState(0);
  const [keyboardTop, setKeyboardTop] = useState(0);
  useLayoutEffect(() => {
    const node = workspace.current;
    if (!node || typeof ResizeObserver === "undefined") return;
    const update = () => setViewport(phoneViewport());
    update();
    // The loading placeholder can leave the toolbar scrolled behind the
    // fixed header. Align once on entry, never during a drag or rotation.
    if (window.scrollY > 0 && !window.location.hash && phoneViewport() === "landscape") {
      window.scrollTo({ top: 0, behavior: "instant" });
    }
    window.addEventListener("resize", update);
    setSize({ width: node.clientWidth, height: node.clientHeight });
    const observer = new ResizeObserver(([{ contentRect }]) => {
      setSize({ width: Math.floor(contentRect.width), height: Math.floor(contentRect.height) });
    });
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

  // A rotation can move the bottom nav in or out of the document flow.
  // Re-measure after applying that change, before painting a stale split.
  useLayoutEffect(() => {
    const node = workspace.current;
    if (node && chromeHeight !== undefined) setSize({ width: node.clientWidth, height: node.clientHeight });
  }, [chromeHeight]);

  const compact = viewport !== "regular" || (width > 0 && width < 724);
  const min = Math.min(50, Math.max(28, Math.ceil(31200 / Math.max(1, width - gutter))));
  const columns = useSplit(widthKey, 50, min, 100 - min, width - gutter);
  useEffect(() => { if (!compact) setWatch(false); }, [compact]);

  // Mobile keyboards can shrink just the visual viewport. Keep the input and
  // controls together, without overriding pinch zoom or sheet/dialog focus.
  useEffect(() => {
    const viewport = window.visualViewport;
    if (!viewport || !compact) { setKeyboardHeight(0); return; }
    let width = window.innerWidth;
    let fullHeight = window.innerHeight;
    const update = () => {
      const typing = document.activeElement?.matches(".simai-code textarea");
      // Some IMEs resize both viewports, others pan the visible area upwards.
      // Never carry a portrait height into the landscape comparison.
      if (!typing || width !== window.innerWidth) {
        width = window.innerWidth;
        fullHeight = window.innerHeight;
      }
      const phone = phoneViewport();
      const covered = Math.max(fullHeight, window.innerHeight) - viewport.height;
      const reduced = phone === "short" || (phone === "landscape"
        ? covered > 44 || viewport.height < 300
        : covered > 100);
      const active = typing && viewport.scale === 1 && reduced;
      setKeyboardHeight(active ? Math.floor(viewport.height) : 0);
      setKeyboardTop(active ? Math.max(0, Math.round(viewport.offsetTop)) : 0);
    };
    update();
    viewport.addEventListener("resize", update);
    viewport.addEventListener("scroll", update);
    window.addEventListener("resize", update);
    document.addEventListener("focusin", update);
    document.addEventListener("focusout", update);
    return () => {
      viewport.removeEventListener("resize", update);
      viewport.removeEventListener("scroll", update);
      window.removeEventListener("resize", update);
      document.removeEventListener("focusin", update);
      document.removeEventListener("focusout", update);
    };
  }, [compact]);

  // A blur between touch down and click resizes the viewport, moving the
  // playback button away from the finger. Keep typing until the action fires.
  useEffect(() => {
    const node = workspace.current?.closest<HTMLElement>(".simai-studio");
    if (!keyboardHeight || !node) return;
    const keepCaret = (event: MouseEvent) => {
      if (event.target instanceof Element && event.target.closest("button")) event.preventDefault();
    };
    node.addEventListener("mousedown", keepCaret);
    return () => node.removeEventListener("mousedown", keepCaret);
  }, [keyboardHeight]);

  return {
    workspace, width, height, ...columns, compact, landscape: viewport === "landscape", measured: width > 0, chromeHeight,
    focus, setFocus, watch: compact && watch, setWatch,
    keyboardHeight: compact ? keyboardHeight : 0, keyboardTop,
  };
}

type Layout = ReturnType<typeof useStudioLayout>;

// Keep a continuous 1:1 response between dragging the divider and resizing
// the square. On wider phones the controls sit to its right instead of below.
function useLandscapeSplit(width: number, height: number) {
  const span = Math.max(1, width - phoneGrip);
  // Mode picker + gaps + 168px pad + two 44px tool targets.
  const available = span - (144 + 6 + 168 + 92);
  const rail = available >= 230;
  const min = Math.ceil((rail ? 144 : 92) * 1000 / span) / 10;
  const max = Math.max(min, Math.floor(Math.min(available, height + (rail ? 48 : -48)) * 1000 / span) / 10);
  const split = useSplit(landscapeKey, tenth((min + max) / 2), min, max, span);
  return {
    ...split, size: Math.round(span * split.ratio / 100), tight: false, grip: phoneGrip,
    transport: rail ? "rail" : "below", pad: undefined,
  };
}

// Keep a square preview and reserve room for playback, the dock and the
// selected tool. Short phones share the first row with the mode picker.
export function usePreviewSplit({ width, height, compact, landscape, workspace, keyboardHeight }: Layout, surface: "source" | "grid" | "pad") {
  // Diagnostics and expanded snippets take space from the preview first.
  // Observe just these controls, whose heights are independent of the split.
  const [extra, setExtra] = useState(0);
  useLayoutEffect(() => {
    if (!compact || landscape || typeof ResizeObserver === "undefined") return;
    const feedback = workspace.current?.querySelector<HTMLElement>(".simai-feedback");
    const symbols = workspace.current?.querySelector<HTMLElement>(".simai-symbols");
    if (!feedback) return;
    const measure = () => {
      const margin = parseFloat(getComputedStyle(feedback).marginBlockStart) || 0;
      setExtra(feedback.offsetHeight + margin + Math.max(0, (symbols?.offsetHeight ?? 0) - 48));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(feedback);
    if (symbols) observer.observe(symbols);
    return () => observer.disconnect();
  }, [compact, landscape, surface, workspace]);

  const tight = height < 550;
  // With 148px of height the playback buttons can go below the mode picker.
  // Narrower handsets must keep a separate 48px column for those buttons.
  const typing = !!keyboardHeight && surface === "source" && tight;
  const canStack = !typing && width >= 194 + 148;
  const controls = tight ? (canStack ? 146 : 194) : 56;
  const picker = tight ? 0 : 58;
  const editor = picker + extra + { pad: 228, grid: tight ? 248 : 292, source: typing ? 136 : 184 }[surface];
  // In a very short keyboard viewport, return the grip's space to the code.
  const adjustable = height - editor > 96 + phoneGrip && width - controls > 96;
  const grip = adjustable ? phoneGrip : 4;
  const span = Math.max(1, height - grip);
  const min = Math.ceil(96 * 1000 / span) / 10;
  const max = adjustable ? Math.floor(Math.min(width - controls, span - editor) * 1000 / span) / 10 : min;
  const initial = Math.min(28, 100 * Math.min(224, width - 192) / span);
  const split = useSplit(heightKey, tenth(initial), min, max, span);
  const side = useLandscapeSplit(width, height);
  if (landscape) return side;
  const size = Math.round(span * split.ratio / 100);
  const remaining = span - size - picker - extra;
  const transport = tight
    ? (canStack && width - size < 194 ? "below" : "mini")
    : width - size >= 192 ? "full" : size >= 196 ? "rail" : "pair";
  return {
    ...split, size, tight, grip, transport,
    pad: remaining < 318 ? "side" : remaining < 370 ? "compact" : "full",
  };
}

export function StudioDivider({ layout, paneId, mode = "desktop" }: {
  layout: ReturnType<typeof useSplit>;
  paneId: string;
  mode?: "desktop" | "portrait" | "landscape";
}) {
  const horizontal = mode === "portrait";
  const mobile = mode !== "desktop";
  // Landscape stores the right-hand preview share, desktop the left editor.
  const direction = mode === "landscape" ? -1 : 1;
  const { ratio, min, max, resize, span, setDraft } = layout;
  const drag = useRef<{ pointer: number; start: number; value: number; moved: boolean } | null>(null);
  const tap = useRef<{ at: number; x: number; y: number } | null>(null);
  useLayoutEffect(() => () => {
    drag.current = null;
    tap.current = null;
    setDraft(null);
  }, [span, mode, setDraft]);

  function cancel(event: PointerEvent) {
    if (drag.current?.pointer !== event.pointerId) return;
    drag.current = null;
    tap.current = null;
    setDraft(null);
  }
  function move(event: PointerEvent, commit: boolean) {
    const start = drag.current;
    if (!start || start.pointer !== event.pointerId) return;
    const delta = (horizontal ? event.clientY : event.clientX) - start.start;
    const next = limit(tenth(start.value + direction * delta * 100 / span), min, max);
    if (commit) drag.current = null;
    if (mobile && event.pointerType === "touch") {
      if (Math.abs(delta) >= 3) start.moved = true;
      if (start.moved) tap.current = null;
      else {
        // Mobile WebKit does not reliably synthesize dblclick on a separator.
        if (!commit) return;
        const { timeStamp: at, clientX: x, clientY: y } = event;
        const last = tap.current;
        if (last && at - last.at < 350 && Math.hypot(x - last.x, y - last.y) < 24) {
          tap.current = null;
          resize(null);
        } else tap.current = { at, x, y };
        return;
      }
    }
    if (next === start.value) setDraft(null);
    else resize(next, commit);
  }
  function key(event: KeyboardEvent) {
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    const step = direction * (event.shiftKey ? 10 : 2);
    const value = {
      [horizontal ? "ArrowUp" : "ArrowLeft"]: ratio - step,
      [horizontal ? "ArrowDown" : "ArrowRight"]: ratio + step,
      Home: min, End: max, Enter: null,
    }[event.key];
    if (value === undefined) return;
    event.preventDefault();
    resize(value);
  }
  const other = tenth(100 - ratio);
  const label = horizontal ? m.studio_height() : m.studio_split();
  const hint = horizontal ? m.studio_height_hint() : mobile ? m.studio_landscape_hint() : m.studio_split_hint();
  return <div className="simai-divider" role="separator" tabIndex={0}
    aria-orientation={horizontal ? "horizontal" : "vertical"}
    data-dragging={layout.dragging} data-readout={mobile ? `${m.studio_watch()} ${ratio}%` : undefined}
    aria-controls={paneId} aria-label={label} title={hint}
    aria-valuemin={min} aria-valuemax={max} aria-valuenow={ratio}
    aria-valuetext={m.studio_split_value({ left: String(mobile ? other : ratio), right: String(mobile ? ratio : other) })}
    onPointerDown={event => {
      if (span <= 0 || event.button !== 0 || !event.isPrimary || drag.current) return;
      if (mobile) event.preventDefault(); // Keep the keyboard and the current text selection.
      event.currentTarget.setPointerCapture(event.pointerId);
      drag.current = { pointer: event.pointerId, start: horizontal ? event.clientY : event.clientX, value: ratio, moved: false };
    }}
    onPointerMove={event => move(event, false)} onPointerUp={event => move(event, true)}
    onPointerCancel={cancel} onLostPointerCapture={cancel}
    onKeyDown={key} onDoubleClick={() => resize(null)}><span /></div>;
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
