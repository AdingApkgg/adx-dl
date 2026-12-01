import { expect, test } from "bun:test";

import { Cubism2Mascot } from "./cubism2";

function mockEngine(settings: object, model?: object) {
  const calls: string[] = [];
  const engine = Object.assign(Object.create(Cubism2Mascot.prototype), {
    settings,
    model,
    matrix: [0.02, 0, 0, 0, 0, -0.02, 0, 0, 0, 0, 1, 0, -1, 1, 0, 1],
    startRandomMotion: (group: string) => calls.push(group),
    startRandomExpression: () => calls.push("expression"),
  }) as Cubism2Mascot;
  return { engine, calls };
}

test("custom hit areas use upstream corner coordinates and select head and body motions", () => {
  const { engine, calls } = mockEngine({
    hit_areas_custom: {
      head_x: [-0.35, 0.6],
      head_y: [0.19, -0.2],
      body_x: [-0.3, -0.25],
      body_y: [0.3, -0.9],
    },
  });
  expect(engine.tap(50, 25, 100, 100).hitArea).toBe("head");
  expect(engine.tap(50, 75, 100, 100).hitArea).toBe("body");
  expect(engine.tap(90, 90, 100, 100).hitArea).toBeNull();
  expect(calls).toEqual(["flick_head", "tap_body"]);
});

test("drawable head and body areas take precedence over custom areas", () => {
  const { engine, calls } = mockEngine({
    expressions: [{ name: "smile", file: "smile.exp.json" }],
    hit_areas: [{ name: "body", id: "BODY" }, { name: "head", id: "HEAD" }],
    hit_areas_custom: { head_x: [-1, 1], head_y: [1, -1] },
  }, {
    getDrawDataIndex: (id: string) => id === "HEAD" ? 0 : 1,
    getTransformedPoints: (id: number) => id === 0 ? [0, 0, 100, 40] : [0, 35, 100, 100],
  });
  expect(engine.tap(50, 37, 100, 100).hitArea).toBe("head");
  expect(engine.tap(50, 75, 100, 100).hitArea).toBe("body");
  expect(calls).toEqual(["expression", "tap_body"]);
});
