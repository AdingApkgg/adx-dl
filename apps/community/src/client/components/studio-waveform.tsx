import { type PointerEvent, useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from "react";
import { m } from "@/paraglide/messages.js";
import { firstHit, type Peaks, type TimingGuide } from "../author/studio-timing";
import type { PreviewRange } from "../lib/chart-preview-practice";

export function timeLabel(seconds: number) {
  const ms = Math.abs(Math.round(seconds * 1000));
  const pad = (n: number, digits = 2) => String(n).padStart(digits, "0");
  return `${seconds < -0.0005 ? "−" : ""}${Math.floor(ms / 60000)}:${pad(Math.floor(ms / 1000) % 60)}.${pad(ms % 1000, 3)}`;
}

type WindowProps = {
  peaks?: Peaks;
  guide: TimingGuide | null;
  /** Display the media clock, keep all editor coordinates in chart seconds. */
  origin: number;
  position: number;
  cursor?: number;
  start?: number;
  span: number;
  range: PreviewRange | null;
};

function paint(ctx: CanvasRenderingContext2D, width: number, height: number, view: WindowProps) {
  const { span, position, origin, peaks, guide, cursor, start, range } = view;
  const left = position - span / 2;
  const scale = width / span;
  const x = (time: number) => Math.round((time - left) * scale);
  const center = Math.round(height * 0.56);
  ctx.clearRect(0, 0, width, height);
  if (range) {
    ctx.fillStyle = "#60a5fa30";
    ctx.fillRect(x(range.start), 0, (range.end - range.start) * scale, height);
  }
  ctx.fillStyle = "#ffffff28";
  ctx.fillRect(0, center, width, 1);
  if (guide) {
    const { timeline } = guide;
    const first = Math.ceil(timeline.beatFromMs(left * 1000));
    const last = Math.floor(timeline.beatFromMs((left + span) * 1000));
    // Avoid unbounded work on an unfinished tempo directive.
    const step = Math.max(1, Math.ceil((last - first) * 6 / width));
    for (let i = 0; i <= width / 6 + 1; i++) {
      const beat = first + i * step;
      if (beat > last || !Number.isFinite(beat)) break;
      const col = x(timeline.msFromBeat(beat) / 1000);
      ctx.fillStyle = beat % 4 ? "#a2c8ed33" : "#bee0ff61";
      ctx.fillRect(col, 14, 1, height - 14);
      ctx.fillStyle = beat % 4 ? "#aacbe5" : "#eaf6ff";
      ctx.fillRect(col, height - (beat % 4 ? 4 : 9), 1, 9);
    }
  }
  if (peaks) {
    const { values, perSecond } = peaks;
    const samples = perSecond / scale;
    const from = (left - origin) * perSecond;
    const color = ctx.createLinearGradient(0, 12, 0, height);
    color.addColorStop(0, "#a0f6ed");
    color.addColorStop(0.5, "#43b4fa");
    color.addColorStop(1, "#80ded8");
    ctx.fillStyle = color;
    for (let col = 0; col < width; col++) {
      const a = Math.floor(from + col * samples);
      const b = Math.min(values.length, Math.max(a + 1, Math.floor(from + (col + 1) * samples)));
      let peak = 0;
      for (let i = Math.max(0, a); i < b; i++) peak = Math.max(peak, values[i]);
      if (!peak) continue;
      const amplitude = Math.max(1, Math.round(Math.min(1, Math.sqrt(peak)) * (height - 15) * 0.46));
      ctx.fillRect(col, center - amplitude, 1, 2 * amplitude);
    }
  }
  ctx.font = "11px ui-monospace, monospace";
  ctx.textAlign = "center";
  ctx.fillStyle = "#bbd1e8";
  const interval = [0.05, 0.1, 0.25, 0.5, 1, 2, 5, 10, 20].find(t => t * scale > 57) ?? 30;
  const firstTime = Math.ceil((left - origin) / interval) * interval;
  for (let i = 0; i <= width / 57 + 1; i++) {
    const t = firstTime + i * interval;
    const col = x(t + origin);
    if (col > width) break;
    if (col > 16 && col < width - 16 && Math.abs(col - width / 2) > 45) {
      ctx.fillText(`${Number(t.toFixed(2))}s`, col, 11);
    }
  }
  if (guide) {
    const { hits } = guide;
    const first = firstHit(hits, left * 1000);
    // A single pass over only visible notes. Group vertical positions by lane.
    const lastColumn = new Map<string, number>();
    for (let i = first; i < Math.min(hits.length, first + 4096); i++) {
      const note = hits[i];
      const col = x(note.timingMs / 1000);
      if (col > width + 5) break;
      const lane = String(note.position);
      if (col - (lastColumn.get(lane) ?? -10) < 3) continue;
      lastColumn.set(lane, col);
      const y = 19 + (height - 28) * ((Number(lane) || 4.5) - 1) / 7;
      const color = note.type === "break" ? "#ffad62" : note.type === "simultaneous" ? "#fff07f"
        : note.type === "slide" ? "#65e6f9" : note.type.startsWith("touch") ? "#82ffbe" : "#ff92c5";
      ctx.lineWidth = 2;
      ctx.strokeStyle = color;
      ctx.fillStyle = "#101e31";
      ctx.beginPath();
      ctx.arc(col, y, height >= 74 ? 3.5 : 2.5, 0, 2 * Math.PI);
      ctx.fill(); ctx.stroke();
    }
  }
  const marker = (time: number, color: string, dashed: boolean) => {
    const col = x(time);
    if (col < 0 || col > width) return;
    ctx.fillStyle = color;
    if (dashed) {
      for (let y = 15; y < height; y += 6) ctx.fillRect(col, y, 1.5, 3);
    } else ctx.fillRect(col - 1, 12, 2, height - 12);
    ctx.beginPath();ctx.moveTo(col - 5, 13);ctx.lineTo(col + 5, 13);ctx.lineTo(col, 20);ctx.fill();
  };
  if (start !== undefined) marker(start, "#d9e5f6", true);
  if (cursor !== undefined) marker(cursor, "#ffca58", true);
  marker(position, "#ff6d77", false);
  ctx.font = "bold 12px ui-monospace, monospace";
  ctx.fillStyle = "#ffffff";
  ctx.fillText(timeLabel(position - origin), width / 2, 11);
}

type Props = WindowProps & {
  min: number; max: number;
  disabled: boolean;
  seek(time: number): void;
  zoom(direction: number): void;
  toggle(): void;
};

export function StudioWaveform(props: Props) {
  const { position, origin, span, min, max, seek, disabled } = props;
  const canvas = useRef<HTMLCanvasElement>(null);
  const drag = useRef<{ id: number; x: number; time: number; moved: boolean } | null>(null);
  const touches = useRef(new Map<number, number>());
  const pinch = useRef(0);
  const [size, setSize] = useState({ width: 0, height: 0 });
  const scroll = useEffectEvent((event: WheelEvent) => {
    if (disabled || !canvas.current || event.metaKey) return;
    event.preventDefault();
    const delta = Math.abs(event.deltaX) > Math.abs(event.deltaY) ? event.deltaX : event.deltaY;
    if (event.ctrlKey) props.zoom(delta < 0 ? 1 : -1);
    else seek(position + (event.shiftKey ? Math.sign(delta) * 0.01 :
      delta * (event.deltaMode ? 16 : 1) * span / canvas.current.clientWidth));
  });
  useEffect(() => {
    const node = canvas.current;
    if (!node || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect;
      setSize({ width: Math.round(width), height: Math.round(height) });
    });
    const wheel = (event: WheelEvent) => scroll(event);
    observer.observe(node);
    node.addEventListener("wheel", wheel, { passive: false });
    return () => { observer.disconnect(); node.removeEventListener("wheel", wheel); };
  }, []);

  useLayoutEffect(() => {
    const node = canvas.current;
    const { width, height } = size;
    if (!node || width < 1 || height < 1) return;
    const scale = Math.min(2, window.devicePixelRatio || 1);
    if (node.width !== Math.round(width * scale) || node.height !== Math.round(height * scale)) {
      node.width = Math.round(width * scale);
      node.height = Math.round(height * scale);
    }
    const ctx = node.getContext("2d");
    if (!ctx) return;
    ctx.setTransform(scale, 0, 0, scale, 0, 0);
    paint(ctx, width, height, props);
  }, [props, size]);

  function distance() {
    const [left, right] = touches.current.values();
    return Math.max(12, Math.abs(right - left));
  }
  function release(id: number) {
    touches.current.delete(id);
    if (drag.current?.id === id) drag.current = null;
  }
  function move(event: PointerEvent<HTMLCanvasElement>, end = false) {
    if (touches.current.has(event.pointerId)) {
      touches.current.set(event.pointerId, event.clientX);
      if (touches.current.size === 2 && !disabled) {
        // Pinch changes the scale around the center line without seeking.
        const width = distance();
        if (width >= pinch.current * 1.3 || width <= pinch.current / 1.3) {
          props.zoom(width > pinch.current ? 1 : -1);
          pinch.current = width;
        }
      }
      if (end) touches.current.delete(event.pointerId);
      if (!drag.current) return;
    }
    const active = drag.current;
    if (disabled || active?.id !== event.pointerId) return;
    const rect = event.currentTarget.getBoundingClientRect();
    const delta = active.x - event.clientX;
    if (Math.abs(delta) > 3) active.moved = true;
    if (active.moved) seek(active.time + delta / rect.width * span);
    else if (end) seek(active.time + ((event.clientX - rect.left) / rect.width - 0.5) * span);
    if (end) drag.current = null;
  }
  return <canvas className="studio-wave" ref={canvas} role="slider" tabIndex={disabled ? -1 : 0}
    data-peaks={props.peaks?.values.length || 0} data-span={span} dir="ltr" aria-disabled={disabled}
    aria-valuemin={Math.round((min - origin) * 1000)} aria-valuemax={Math.round((max - origin) * 1000)}
    aria-valuenow={Math.round((position - origin) * 1000)} aria-valuetext={timeLabel(position - origin)}
    aria-label={m.studio_wave()} title={m.studio_wave_hint()}
    onPointerDown={event => {
      if (disabled || event.button !== 0) return;
      const touch = event.pointerType === "touch";
      if (!event.isPrimary && (!touch || touches.current.size !== 1)) return;
      if (touch || document.activeElement instanceof HTMLTextAreaElement) event.preventDefault();
      event.currentTarget.setPointerCapture(event.pointerId);
      if (touch) {
        touches.current.set(event.pointerId, event.clientX);
        if (touches.current.size === 2) {
          drag.current = null;
          pinch.current = distance();
          return;
        }
      }
      drag.current = { id: event.pointerId, x: event.clientX, time: position, moved: false };
    }}
    onPointerMove={event => move(event)} onPointerUp={event => move(event, true)}
    onPointerCancel={event => release(event.pointerId)} onLostPointerCapture={event => release(event.pointerId)}
    onKeyDown={event => {
      if (disabled || event.ctrlKey || event.metaKey) return;
      const step = event.shiftKey ? 0.1 : event.altKey ? 0.001 : 0.01;
      const next = { Home: min, End: max, ArrowLeft: position - step, ArrowRight: position + step,
        ArrowDown: position - step, ArrowUp: position + step, PageDown: position - span / 2, PageUp: position + span / 2 }[event.key];
      if (next !== undefined) { event.preventDefault(); seek(next); }
      if (event.key === " ") { event.preventDefault(); if (!event.repeat) props.toggle(); }
      if (["+", "=", "-"].includes(event.key)) { event.preventDefault(); props.zoom(event.key === "-" ? -1 : 1); }
    }}
  />;
}
