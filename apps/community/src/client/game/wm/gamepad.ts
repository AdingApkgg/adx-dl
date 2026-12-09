import { RING_SIZE } from "../play-controls";

export type GamepadSample = Pick<Gamepad, "id" | "index" | "mapping" | "connected"> & {
  readonly buttons: ArrayLike<Pick<GamepadButton, "pressed">>;
};
export type GamepadReader = () => ArrayLike<GamepadSample | null>;
export type GamepadAccess = {
  status: "ready" | "waiting" | "unsupported" | "blocked";
  pads: ReturnType<GamepadReader>;
};

/** Read only. Some browsers hide devices until a physical button press in a focused tab. */
export function readGamepads(browser?: { getGamepads?: GamepadReader }): GamepadAccess {
  if (typeof browser?.getGamepads !== "function") return { status: "unsupported", pads: [] };
  try {
    const pads = browser.getGamepads();
    for (let i = 0; i < pads.length; i++) if (pads[i]?.connected) return { status: "ready", pads };
    return { status: "waiting", pads };
  } catch {
    // E.g. a Permissions Policy denying gamepad access in a frame.
    return { status: "blocked", pads: [] };
  }
}

type Device = { id: string; mapping: GamepadMappingType; blocked: number; held: number };

/** Tracks an eight-bit logical ring per browser slot. An initial held button must go up to arm. */
export class GamepadPoller {
  private devices = new Map<number, Device>();

  reset(): void { this.devices.clear(); }

  disconnect(index: number): number {
    this.devices.delete(index);
    let held = 0;
    for (const device of this.devices.values()) held |= device.held;
    return held;
  }

  poll(pads: ReturnType<GamepadReader>, map: readonly (number | null)[], selected: number | null): number {
    const seen = new Set<number>();
    let held = 0;
    for (let i = 0; i < pads.length; i++) {
      const pad = pads[i];
      if (!pad?.connected || (selected !== null && pad.index !== selected)) continue;
      seen.add(pad.index);
      let down = 0;
      for (let spoke = 0; spoke < RING_SIZE; spoke++) {
        const button = map[spoke];
        if (button != null && pad.buttons[button]?.pressed) down |= 1 << spoke;
      }
      let device = this.devices.get(pad.index);
      if (!device || device.id !== pad.id || device.mapping !== pad.mapping) {
        device = { id: pad.id, mapping: pad.mapping, blocked: down, held: 0 };
        this.devices.set(pad.index, device);
      }
      device.blocked &= down;
      device.held = down & ~device.blocked;
      held |= device.held;
    }
    for (const index of this.devices.keys()) if (!seen.has(index)) this.devices.delete(index);
    return held;
  }
}
