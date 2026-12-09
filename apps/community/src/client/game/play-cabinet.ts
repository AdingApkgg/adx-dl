import { buttonAngle } from "./wm/slide";

export const CABINET_SECTORS = Array.from({ length: 8 }, (_, index) => ({
  lane: index + 1, center: buttonAngle(index + 1),
}));

export type CabinetFlash = { color: string; until: number };

const cabinetKey = "adxc-play-cabinet-v1";
export function loadCabinetLights(): boolean {
  try { return globalThis.localStorage?.getItem(cabinetKey) === "1"; }
  catch { return false; }
}
export function saveCabinetLights(enabled: boolean): boolean {
  try { globalThis.localStorage.setItem(cabinetKey, enabled ? "1" : "0"); return true; }
  catch { return false; }
}

export function cabinetLight(held: boolean, flash: CabinetFlash | undefined, now: number, reduced: boolean) {
  if (held) return { color: "#9cf4e5", opacity: 0.9 };
  if (!reduced && flash && flash.until > now) return { color: flash.color, opacity: Math.min(1, (flash.until - now) / 160) };
  return null;
}

export function drawCabinetLights(ctx: CanvasRenderingContext2D, { cx, cy, radius }: { cx: number; cy: number; radius: number },
  isHeld: (lane: number) => boolean, flashes: ReadonlyMap<number, CabinetFlash>, now: number, reduced: boolean) {
  ctx.save();
  ctx.lineCap = "round";
  ctx.lineWidth = Math.max(2, radius * 0.023);
  for (const { lane, center } of CABINET_SECTORS) {
    const light = cabinetLight(isHeld(lane), flashes.get(lane), now, reduced);
    ctx.strokeStyle = light?.color ?? "#84abbb";
    ctx.globalAlpha = light?.opacity ?? 0.24;
    ctx.beginPath();
    ctx.arc(cx, cy, radius * 1.04, center - Math.PI * 0.095, center + Math.PI * 0.095);
    ctx.stroke();
  }
  ctx.restore();
}
