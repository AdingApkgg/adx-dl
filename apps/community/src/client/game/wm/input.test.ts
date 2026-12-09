import { expect, test } from "bun:test";
import { Window } from "happy-dom";
import { DEFAULT_PLAY_CONTROLS } from "../play-controls";
import { areaCenter } from "./areas";
import type { GamepadSample } from "./gamepad";
import { type ButtonPress, InputManager } from "./input";

type KeyboardInit = ConstructorParameters<Window["KeyboardEvent"]>[1];

function setup() {
  const win = new Window();
  const canvas = win.document.createElement("canvas");
  win.document.body.append(canvas);
  const layout = { cx: 100, cy: 100, radius: 100 };
  const input = new InputManager();
  const controller = new AbortController();
  let active = true;
  let pads: (GamepadSample | null)[] = [];
  const attach = () => input.init(canvas as unknown as HTMLCanvasElement, () => layout, {
    signal: controller.signal,
    active: () => active,
    readGamepads: () => pads,
  });
  const key = (type = "keydown", init: KeyboardInit = {}) => new win.KeyboardEvent(type, {
    code: "KeyW", bubbles: true, composed: true, ...init,
  });
  const pointer = (type = "pointerdown", x = 100, y = 100) => new win.PointerEvent(type, {
    bubbles: true, cancelable: true, clientX: x, clientY: y, pointerId: 1,
  });
  return { win, canvas, layout, input, controller, attach, key, pointer,
    setActive(value: boolean) { active = value; },
    setPads(value: (GamepadSample | null)[]) { pads = value; },
  };
}

test("inactive, modified, repeated and editor-target presses never reach the game", async () => {
  const { win, canvas, input, controller, attach, key, pointer, setActive } = setup();
  try {
    attach();
    setActive(false);
    win.dispatchEvent(key());
    const down = pointer();
    canvas.dispatchEvent(down);
    expect(down.defaultPrevented).toBe(false);
    setActive(true);
    canvas.dispatchEvent(pointer("pointermove", 130, 30));
    for (const modifier of [{ ctrlKey: true }, { metaKey: true }, { altKey: true }, { shiftKey: true }, { repeat: true }, { isComposing: true }]) {
      win.dispatchEvent(key("keydown", modifier));
    }
    for (const tag of ["input", "textarea", "select"] as const) {
      const editor = win.document.createElement(tag);
      win.document.body.append(editor);
      editor.dispatchEvent(key());
    }
    const editor = win.document.createElement("div");
    editor.setAttribute("contenteditable", "true");
    const child = win.document.createElement("span");
    editor.append(child);
    win.document.body.append(editor);
    child.dispatchEvent(key());
    expect(input.flushButtons()).toEqual([]);
    expect(input.flushAreas()).toEqual([]);
    expect(input.isHeld(1)).toBe(false);
    win.dispatchEvent(key());
    expect(input.flushButtons().map(({ value }) => value)).toEqual([1]);
    // Release still works when the controller changes active state between events.
    setActive(false);
    win.dispatchEvent(key("keyup", { ctrlKey: true }));
    expect(input.isHeld(1)).toBe(false);
  } finally {
    controller.abort();
    await win.happyDOM.close();
  }
});

test("a focused native button or link can use a mapped key without triggering gameplay", async () => {
  const { win, input, attach, key, controller } = setup();
  try {
    attach();
    input.setControls({ ...DEFAULT_PLAY_CONTROLS, keyboardEnabled: true, keyboardMap: ["Space", "Enter"] });
    const button = win.document.createElement("button");
    const link = win.document.createElement("a");
    link.href = "#settings";
    win.document.body.append(button, link);
    const space = key("keydown", { code: "Space", cancelable: true });
    button.dispatchEvent(space);
    const enter = key("keydown", { code: "Enter", cancelable: true });
    link.dispatchEvent(enter);
    expect(space.defaultPrevented).toBe(false);
    expect(enter.defaultPrevented).toBe(false);
    expect(input.flushButtons()).toEqual([]);
    win.dispatchEvent(key("keydown", { code: "Space" }));
    expect(input.flushButtons().map(({ value }) => value)).toEqual([1]);
  } finally {
    controller.abort();
    await win.happyDOM.close();
  }
});

test("clear, blur and abort release both input sources, discard presses and prevent stale drags", async () => {
  const { win, canvas, input, controller, attach, key, pointer } = setup();
  try {
    canvas.style.touchAction = "pan-x";
    attach();
    const releases: string[] = [];
    input.onAreaChange = (area, held) => { if (!held) releases.push(area); };
    const pressBoth = () => {
      win.dispatchEvent(key());
      canvas.dispatchEvent(pointer());
      expect(input.isHeld(1)).toBe(true);
      expect(input.isAreaHeld("C1")).toBe(true);
    };
    const expectCleared = () => {
      expect(input.isHeld(1)).toBe(false);
      expect(input.isAreaHeld("C2")).toBe(false);
      expect(input.flushButtons()).toEqual([]);
      expect(input.flushAreas()).toEqual([]);
    };
    pressBoth();
    input.clear();
    expectCleared();
    expect(releases.sort()).toEqual(["A1", "B1", "C"]);
    canvas.dispatchEvent(pointer("pointermove", 130, 30));
    expectCleared();
    pressBoth();
    win.dispatchEvent(new win.Event("blur"));
    expectCleared();
    pressBoth();
    controller.abort();
    expectCleared();
    expect(canvas.style.touchAction).toBe("pan-x");
    canvas.dispatchEvent(pointer());
    win.dispatchEvent(key());
    expectCleared();
    attach(); // An already-aborted lifetime must not reinstall listeners or alter styles.
    win.dispatchEvent(key());
    expectCleared();
    expect(canvas.style.touchAction).toBe("pan-x");
  } finally {
    controller.abort();
    await win.happyDOM.close();
  }
});

const gamepad = (pressed: boolean, index = 0): GamepadSample => ({
  index, id: `simulated ${index}`, mapping: "", connected: true, buttons: [{ pressed }],
});

test("external keyboard is opt-in and remapping drops just keyboard holds", async () => {
  const { win, input, attach, key, controller } = setup();
  const external = { ...DEFAULT_PLAY_CONTROLS, keyboardMap: ["Numpad4"] };
  try {
    attach();
    input.setControls(external);
    win.dispatchEvent(key("keydown", { code: "Numpad4" }));
    expect(input.flushButtons()).toEqual([]);
    input.setControls({ ...external, keyboardEnabled: true });
    win.dispatchEvent(key());
    expect(input.flushButtons()).toEqual([]);
    const down = key("keydown", { code: "Numpad4", cancelable: true });
    win.dispatchEvent(down);
    expect(down.defaultPrevented).toBe(true);
    expect(input.flushButtons().map(({ value }) => value)).toEqual([1]);
    expect(input.flushAreas().map(({ value }) => value)).toEqual(["A1", "B1"]);
    input.panelDown("B1", 10);
    input.setControls({ ...external, keyboardEnabled: true });
    expect(input.isHeld(1)).toBe(true); // Equivalent settings don't invalidate live input.
    input.setControls({ ...external, keyboardEnabled: true, keyboardMap: [null, "Numpad4"] });
    expect(input.isHeld(1)).toBe(false);
    expect(input.isAreaHeld("B1")).toBe(true);
    win.dispatchEvent(key("keydown", { code: "Numpad4", repeat: true }));
    expect(input.flushButtons()).toEqual([]);
    win.dispatchEvent(key("keyup", { code: "Numpad4" }));
    win.dispatchEvent(key("keydown", { code: "Numpad4" }));
    expect(input.flushButtons().map(({ value }) => value)).toEqual([2]);
  } finally {
    controller.abort();
    await win.happyDOM.close();
  }
});

test("gamepad samples queue one spoke on the frame timebase and merge with keyboard, touch and serial", async () => {
  const { win, canvas, layout, input, attach, key, pointer, setPads, controller } = setup();
  try {
    attach();
    setPads([gamepad(false)]);
    input.pollGamepads(10);
    setPads([gamepad(true)]);
    input.pollGamepads(11);
    expect(input.flushButtons()).toEqual([]);
    input.setControls({ ...DEFAULT_PLAY_CONTROLS, gamepadEnabled: true });
    input.pollGamepads(20); // Enabling while held is not a press.
    expect(input.flushButtons()).toEqual([]);
    setPads([gamepad(false)]);
    input.pollGamepads(25);
    setPads([gamepad(true)]);
    input.captureLatency = true;
    const feedback: ButtonPress[] = [];
    input.onButtonPress = press => { feedback.push(press); };
    input.pollGamepads(30);
    input.pollGamepads(31);
    expect(feedback).toEqual([{ source: "gamepad", button: 1, at: 30, eventAt: 30 }]);
    expect(input.flushButtons()).toEqual([{
      value: 1, at: 30, timing: { source: "gamepad", eventAt: 30, receivedAt: expect.any(Number), queuedAt: expect.any(Number) },
    }]);
    expect(input.flushAreas().map(({ value, at }) => [value, at])).toEqual([["A1", 30], ["B1", 30]]);
    expect(input.isHeld(1)).toBe(true);
    const point = areaCenter("A1", layout);
    canvas.dispatchEvent(pointer("pointerdown", point.x, point.y));
    win.dispatchEvent(key());
    input.panelDown("B1", 35);
    setPads([]);
    input.pollGamepads(40);
    win.dispatchEvent(key("keyup"));
    expect(input.isHeld(1)).toBe(true);
    expect(input.isAreaHeld("B1")).toBe(true);
    expect(input.isAreaHeld("A1")).toBe(true);
    canvas.dispatchEvent(pointer("pointerup", point.x, point.y));
    input.panelUp("B1");
    expect(input.isHeld(1)).toBe(false);
    expect(input.isAreaHeld("B1")).toBe(false);
  } finally {
    controller.abort();
    await win.happyDOM.close();
  }
});

test("clear, inactive polling, and browser disconnect never re-arm a retained gamepad hold", async () => {
  const { win, input, attach, setPads, setActive, controller } = setup();
  try {
    attach();
    input.setControls({ ...DEFAULT_PLAY_CONTROLS, gamepadEnabled: true });
    setPads([gamepad(false)]);
    input.pollGamepads(10);
    setPads([gamepad(true)]);
    input.pollGamepads(20);
    expect(input.isHeld(1)).toBe(true);
    input.clear();
    input.pollGamepads(30);
    expect(input.isHeld(1)).toBe(false);
    expect(input.flushButtons()).toEqual([]);
    expect(input.flushAreas()).toEqual([]);
    setActive(false);
    setPads([gamepad(false)]);
    input.pollGamepads(40);
    setPads([gamepad(true)]);
    input.pollGamepads(50);
    setActive(true);
    input.pollGamepads(60);
    expect(input.isHeld(1)).toBe(false);
    setPads([gamepad(false)]);
    input.pollGamepads(70);
    setPads([gamepad(true)]);
    input.pollGamepads(80);
    expect(input.isHeld(1)).toBe(true);
    const event = new win.Event("gamepaddisconnected");
    Object.defineProperty(event, "gamepad", { value: gamepad(false) });
    win.dispatchEvent(event);
    expect(input.isHeld(1)).toBe(false);
    input.pollGamepads(90);
    expect(input.isHeld(1)).toBe(false);
    controller.abort();
    input.pollGamepads(100);
    expect(input.flushButtons()).toEqual([]);
  } finally {
    controller.abort();
    await win.happyDOM.close();
  }
});
