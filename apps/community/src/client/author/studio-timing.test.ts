import { expect, test } from "bun:test";
import { mediaOrigin, previewAudioStart } from "../lib/chart-preview-controls";
import { analyzeStudio } from "./studio-analysis";
import { StudioCues } from "./studio-cues";
import { editBody, openingPosition, scoreBody, setTrackTempo } from "./studio-document";
import { timingExample } from "./studio-example";
import { alignedFirst, audioPeaks, firstHit, nearestCell, tapTempo, timingGuide } from "./studio-timing";

test("difficulty edits preserve adjacent sections even when typing outruns the worker", () => {
  const input = "&title=long, title\n&InOtE_2 =\n(120){4}1,E\n &inote_5=(132){8}8,E\n&x=keeP";
  expect(openingPosition(input)).toEqual({ slot: 2, offset: input.indexOf("1,E") });
  expect(openingPosition("&inote_1=\n&inote_6=(120){8},E").slot).toBe(6);
  const body = scoreBody(input, 2)!;
  expect(input.slice(body.start, body.end)).toBe("\n(120){4}1,E");
  const edit = editBody(input, body, { source: "(99){8}7,2,E", offset: 7 });
  expect(edit.source).toBe(input.replace("\n(120){4}1,E", "(99){8}7,2,E"));
  expect(edit.source[edit.offset]).toBe("7");
  const fresh = scoreBody(edit.source, 2)!;
  expect(editBody(edit.source, fresh, { source: "", offset: 0 }).source).toContain("&InOtE_2 =\n &inote_5=");
  const changed = setTrackTempo(edit.source, edit.offset, 2, 123.4)!;
  expect(changed.source).toBe(edit.source.replace("(99)", "(123.4)"));
  expect(changed.source[changed.offset]).toBe("7");
  expect(setTrackTempo(changed.source, 1, 5, 0)).toBeNull();
  expect(setTrackTempo(changed.source, 1, 6, 120)).toBeNull();
});

test("calibration is expressed in media time, including negative offsets and changed BPM", () => {
  const input = "&first=-0.25\n&inote_5=(120){4}1,2,(90)3,4,5,E";
  const track = analyzeStudio(input).difficulties[0];
  const fourth = track.cells[3];
  expect(nearestCell(track, fourth.chartSeconds - 0.02)).toBe(fourth);
  expect(nearestCell(track, -1)).toBe(track.cells[0]);
  expect(nearestCell(track, 1e6)).toBe(track.cells.at(-1)!);
  const first = alignedFirst(-0.25, fourth.chartSeconds, fourth.chartSeconds + 0.031);
  expect(first).toBe(-0.219);
  expect(previewAudioStart(2, 120, -219, 0.5).delay).toBeCloseTo(0.438);
  const origin = mediaOrigin({ bpm: 120, firstMs: 5250 });
  expect(origin).toBe(-3.25);
  expect(previewAudioStart(origin, 120, 5250, 1)).toEqual({ delay: 0, offset: 0 });
  const { hits, timeline } = timingGuide(track.chart!);
  expect(firstHit(hits, 2100)).toBe(1);
  expect(timeline.msFromBeat(fourth.beat + 4)).toBeCloseTo(fourth.chartSeconds * 1000);
});

test("tap tempo counts intervals, adjusts for speed and forgets stale taps", () => {
  const halfSpeed = tapTempo([100, 1100], 2100, 0.5);
  expect(halfSpeed.bpm).toBe(120);
  expect(tapTempo(halfSpeed.times, 5000, 1)).toEqual({ times: [5000], bpm: null });
  expect(tapTempo([100], 100, 1).bpm).toBeNull();
  expect(tapTempo([100, 599, 1101], 1600, 1).bpm).toBe(120);
});

test("waveform retains impulses in either channel and cancels stale work", async () => {
  const samples = [new Float32Array(100), new Float32Array(100)];
  samples[0][21] = 0.5; samples[1][21] = -0.5; samples[1][99] = -0.75;
  const buffer = {
    sampleRate: 44000, length: 100, numberOfChannels: 2, getChannelData: (i: number) => samples[i],
  } as AudioBuffer;
  const signal = new AbortController();
  const peaks = await audioPeaks(buffer, signal.signal);
  expect(peaks?.perSecond).toBe(1000);
  expect(Array.from(peaks!.values)).toEqual([0.5, 0, 0.75]);
  signal.abort();
  expect(await audioPeaks(buffer, signal.signal)).toBeUndefined();
});

test("exercise audio contains a transient at the first beat and every 500 ms", async () => {
  const doc = timingExample("Test");
  const parsed = analyzeStudio(doc.source);
  expect(parsed.diagnostics).toEqual([]);
  expect(parsed.difficulties[0].cells[0].seconds).toBe(0.25);
  const view = new DataView(await doc.media.audio!.arrayBuffer());
  const rate = view.getUint32(24, true);
  const sample = (seconds: number) => view.getInt16(44 + Math.round(seconds * rate) * 2, true);
  expect(sample(0)).toBe(0);
  for (let i = 0; i < 40; i++) {
    expect(sample(0.25 + i / 2)).toBeGreaterThan(9000);
    expect(sample(0.5 + i / 2)).toBe(0);
  }
});

test("scheduled cues share the media clock, deduplicate chords and stop across seeks", () => {
  const track = analyzeStudio("&inote_5=(120){4}1/5,2,3,4,E").difficulties[0];
  const clicks: number[] = [];
  let stopped = 0;
  const context = {
    currentTime: 15, sampleRate: 48000,
    createBuffer: () => ({ sampleRate: 48000, getChannelData: () => new Float32Array(100) }),
    createBufferSource: () => ({
      start(t: number) { clicks.push(t); }, stop() { stopped++; }, connect() {}, disconnect() {},
    }),
  } as unknown as AudioContext;
  const cues = new StudioCues();
  const guide = timingGuide(track.chart!);
  cues.configure("note", guide);
  cues.schedule(context, 1.95, 0.5, 3);
  cues.schedule(context, 1.99, 0.5, 3);
  expect(clicks).toHaveLength(1);
  expect(clicks[0]).toBeCloseTo(15.1);
  cues.configure("beat", guide);
  expect(stopped).toBe(1);
  cues.schedule(context, 2.45, 1, 2.48);
  expect(clicks).toHaveLength(1);
  cues.schedule(context, 2.48, 1, 3);
  expect(clicks[1]).toBeCloseTo(15.02);
  cues.stop();
  expect(stopped).toBe(2);
});
