export const NOTE_APPEARANCE_KINDS = ["tap", "hold", "touch", "slide"] as const;
export type NoteAppearanceKind = (typeof NOTE_APPEARANCE_KINDS)[number];
export type NoteAppearance = Partial<Record<NoteAppearanceKind, { color?: string; scale?: number }>>;
export const NOTE_APPEARANCE_MIN_SCALE = 0.75;
export const NOTE_APPEARANCE_MAX_SCALE = 1.25;

/** 仅允许 RGB 色值与有限的缩放范围；默认设置省略，可直接用于持久化。 */
export function normalizeNoteAppearance(value: unknown): NoteAppearance {
  if (typeof value !== "object" || value === null) return {};
  const input = value as Record<string, unknown>;
  const normalized: NoteAppearance = {};
  for (const kind of NOTE_APPEARANCE_KINDS) {
    const entry = input[kind];
    if (typeof entry !== "object" || entry === null) continue;
    const { color, scale } = entry as Record<string, unknown>;
    const validColor = typeof color === "string" && /^#[0-9a-f]{6}$/i.test(color) ? color.toLowerCase() : undefined;
    const validScale = typeof scale === "number" && Number.isFinite(scale)
      ? Math.max(NOTE_APPEARANCE_MIN_SCALE, Math.min(NOTE_APPEARANCE_MAX_SCALE, scale))
      : 1;
    if (validColor || validScale !== 1) normalized[kind] = {
      ...(validColor && { color: validColor }),
      ...(validScale !== 1 && { scale: validScale }),
    };
  }
  return normalized;
}
