// Protocol adapted from AdingApkgg/wm, packages/gameplay/src/panel.ts (MIT; see NOTICE.md).
import type { Area } from "./areas";

const SLOTS: readonly (Area | null)[] = [
  "A1", "A2", "A3", "A4", "A5", "A6", "A7", "A8",
  "B1", "B2", "B3", "B4", "B5", "B6", "B7", "B8",
  "C", "C", // The wire has C1 and C2; gameplay has one centre pad.
  "D1", "D2", "D3", "D4", "D5", "D6", "D7", "D8",
  "E1", "E2", "E3", "E4", "E5", "E6", "E7", "E8",
  null,
];
const FRAME_LEN = 9;
const OPEN = 0x28;
const CLOSE = 0x29;

export const HANDSHAKE: readonly string[] = [
  "{RSET}",
  "{HALT}",
  ...Array.from({ length: 34 }, (_, i) => `{1${String.fromCharCode(0x41 + i)}r2}`),
  "{STAT}",
];

/** `( + seven bytes of LSB-first flags + )`. Only the low five bits of each body byte count. */
export class PanelParser {
  private readonly pending: number[] = [];

  push(bytes: ArrayLike<number>): Area[][] {
    const frames: Area[][] = [];
    for (let i = 0; i < bytes.length; i++) {
      const byte = bytes[i];
      if (!this.pending.length && byte !== OPEN) continue;
      this.pending.push(byte);
      if (this.pending.length < FRAME_LEN) continue;
      if (byte === CLOSE) {
        const held = new Set<Area>();
        SLOTS.forEach((area, slot) => {
          const body = this.pending[1 + Math.floor(slot / 5)];
          if (area && (body & (1 << (slot % 5)))) held.add(area);
        });
        frames.push([...held]);
        this.reset();
      } else {
        // Delimiters can occur in the body, so only look for a new start after a failed frame.
        const next = this.pending.indexOf(OPEN, 1);
        this.pending.splice(0, next === -1 ? FRAME_LEN : next);
      }
    }
    return frames;
  }

  reset(): void {
    this.pending.length = 0;
  }
}
