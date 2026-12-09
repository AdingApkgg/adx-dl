import { expect, test } from "bun:test";
import { GuideTrack } from "./guide";

test("guide coalesces hits, schedules in context time, and cancels pending ticks", () => {
  const scheduled: number[] = [];
  const stopped: number[] = [];
  const guide = new GuideTrack((when) => {
    scheduled.push(when);
    return { stop: () => { stopped.push(when); } };
  });
  guide.setEvents([1.4, 1.3, 1.3000001, 1, 0.5]);
  guide.update(1, 5, 5.2);
  expect(scheduled).toEqual([]);
  guide.reset(1);
  guide.update(1, 5, 5.2);
  expect(scheduled).toEqual([5.3, 5.4]);
  guide.stop();
  expect(stopped).toEqual(scheduled);
  guide.reset(1.4);
  guide.update(1.4, 7, 7);
  expect(scheduled).toEqual([5.3, 5.4, 7]);
  guide.stop();
  expect(stopped).toEqual(scheduled);
});
