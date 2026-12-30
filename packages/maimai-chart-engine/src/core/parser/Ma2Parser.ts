import type {
  Chart,
  ChartLevels,
  ChartDesigners,
  ChartDifficulty,
  AvailableDifficulties,
  Note,
  TapNote,
  HoldStartNote,
  HoldEndNote,
  SlideNote,
  TouchNote,
  TouchHoldStartNote,
  TouchHoldEndNote,
  BpmEvent,
  DivisorEvent,
  SlideSegment,
  ButtonPosition,
  TouchPosition,
} from "../../types";
import { makeMa2Clock, tickRatio } from "../timing/Ma2Clock";
import { isUpperHalf } from "../../utils/slideAreaSteps";

// 本地补丁。仅在交给渲染器时转成浮点数。限制单字段宽度，
// 避免在不受信任的输入上构造任意大的整数。
function readTick(token: string): bigint | undefined {
  return /^\d{1,1024}$/.test(token) ? BigInt(token) : undefined;
}

const SLIDE_COMMANDS = new Set([
  "SI_",
  "SCR",
  "SCL",
  "SXR",
  "SXL",
  "SUL",
  "SUR",
  "SV_",
  "SVP",
  "SF_",
  "SWF",
  "SSL",
  "SSR",
  "SLL",
  "SLR",
]);

/** 占用一个原始记录序号的指令；漏掉其一会让 sourceNoteIndex 与文件记录号错位。 */
const RECORD_COMMANDS = new Set(["TAP", "HLD", "STR", "TTP", "THO", ...SLIDE_COMMANDS]);

/** 把 MA2 的 0-7 键位索引转成引擎的 1-8 键位，越界回退到 1。 */
function getButtonPosition(val: number): ButtonPosition {
  const pos = val + 1;
  if (pos >= 1 && pos <= 8) return pos as ButtonPosition;
  return 1;
}

function offsetButtonPosition(pos: ButtonPosition, offset: number): ButtonPosition {
  return (((((pos - 1 + offset) % 8) + 8) % 8) + 1) as ButtonPosition;
}

const SIMPLE_SLIDE_MAP: Record<string, SlideSegment["type"]> = {
  SI_: "-",
  SUL: "p",
  SUR: "q",
  SXL: "pp",
  SXR: "qq",
  SV_: "v",
  SVP: "v",
  SF_: "w",
  SWF: "w",
  SSL: "s",
  SSR: "z",
};

/** 根据滑键指令与起止键位构建 Slide 段落；不认识的指令返回 null。 */
function createSlideSegments(
  mainType: string,
  startPos: ButtonPosition,
  endPos: ButtonPosition,
): SlideSegment[] | null {
  const simpleType = SIMPLE_SLIDE_MAP[mainType];
  if (simpleType) return [{ type: simpleType, startPos, endPos }];

  switch (mainType) {
    case "SCR":
      return [{ type: isUpperHalf(startPos) ? ">" : "<", startPos, endPos }];
    case "SCL":
      return [{ type: isUpperHalf(startPos) ? "<" : ">", startPos, endPos }];
    // grand-V（折线）：单段 V，以起点沿圆周偏转 2 轨（start∓2）为拐点走 L 形
    case "SLL":
      return [{ type: "V", startPos, endPos, midPos: offsetButtonPosition(startPos, -2) }];
    case "SLR":
      return [{ type: "V", startPos, endPos, midPos: offsetButtonPosition(startPos, 2) }];
    default:
      return null;
  }
}

/** 校验是否为有效 Touch 区域（C/C1/C2 或 A/B/D/E 加 1-8 键位）。 */
function isTouchPosition(pos: string): pos is TouchPosition {
  if (pos === "C" || pos === "C1" || pos === "C2") return true;
  const region = pos[0];
  const num = Number.parseInt(pos.substring(1), 10);
  return ["A", "B", "D", "E"].includes(region) && !Number.isNaN(num) && num >= 1 && num <= 8;
}

function createSlideNote(params: {
  position: ButtonPosition;
  timing: number;
  measure: number;
  positionInMeasure: number;
  bpm: number;
  isStartBreak: boolean;
  isEx: boolean;
  isHeadless?: boolean;
}): SlideNote {
  return {
    position: params.position,
    timing: params.timing,
    timingMs: 0,
    type: "slide",
    measure: params.measure,
    positionInMeasure: params.positionInMeasure,
    scale: 1,
    bpm: params.bpm,
    isHeadless: params.isHeadless,
    headlessMode: params.isHeadless ? "fade" : undefined,
    isStartBreak: params.isStartBreak,
    isEx: params.isEx,
    duration: 0,
    durationMs: 0,
    delayMs: 0,
    slideSegments: [],
    allSlideSegments: [],
    allDurations: [],
    allDurationMs: [],
    allDelayMs: [],
    allCustomLengths: [],
    isSplitSlide: false,
  };
}

/**
 * 解析 MA2 格式谱面并输出统一的 Chart 对象。
 *
 * 开头会插入 1 小节（4 拍）前奏偏移，所有音符和事件时间戳均向后推。
 *
 * @throws {Error} 谱面缺少 RESOLUTION 或 BPM_DEF 声明时抛错。
 */
export function parseMa2Chart(ma2Text: string, difficulty: ChartDifficulty): Chart {
  const lines = ma2Text.split(/\r?\n/);

  let resolution: bigint | undefined;
  let initialBpm: number | undefined;
  let designer = "";
  let title = "";
  let artist = "";
  let playLevel = "";

  const notes: Note[] = [];
  const bpmEvents: BpmEvent[] = [];
  const divisorEvents: DivisorEvent[] = [];

  let sourceNoteIndex = 0;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (line === "" || line.startsWith("#")) continue;

    const tokens = line.split(/\s+/);
    if (tokens.length < 2) continue;

    const cmd = tokens[0].toUpperCase();

    // 碰到数字说明已进入数据区，跳过头部解析
    if (/^\d+$/.test(cmd)) continue;

    switch (cmd) {
      case "RESOLUTION": {
        const val = readTick(tokens[1]);
        if (val) resolution = val;
        break;
      }
      case "BPM_DEF": {
        const val = Number.parseFloat(tokens[1]);
        if (!Number.isNaN(val)) initialBpm = val;
        break;
      }
      case "CREATOR":
      case "DESIGNER":
        designer = tokens.slice(1).join(" ");
        break;
      case "PLAYLEVEL":
        playLevel = tokens[1] || "";
        break;
      case "TITLE":
        title = tokens.slice(1).join(" ");
        break;
      case "ARTIST":
        artist = tokens.slice(1).join(" ");
        break;
    }
  }

  if (resolution === undefined) {
    throw new Error("MA2 文件缺少 RESOLUTION 声明");
  }
  if (initialBpm === undefined) {
    throw new Error("MA2 文件缺少 BPM_DEF 声明");
  }

  interface RawBpmEvent {
    tick: bigint;
    timing: number;
    bpm: number;
  }
  const rawBpmEvents: RawBpmEvent[] = [];

  // 本地补丁：关联和求时差都使用文件里的整数 tick。
  type Window = { start: bigint; delay: bigint; length: bigint };
  const windows = new Map<SlideNote, Window[]>();
  const ticks = new Map<Note, bigint>();
  const holds = new Map<HoldStartNote | TouchHoldStartNote, bigint>();
  const append = (note: Note, tick: bigint) => {
    notes.push(note);
    ticks.set(note, tick);
  };
  const slideNotesList: SlideNote[] = [];
  // 本地补丁。TAP 和 STR 都可以是滑道头。没有头的每条滑道独立，
  // 只在前面确有同一时刻、同一键位的头部时才复用它。
  const owners = new Map<bigint, SlideNote>();

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (line === "" || line.startsWith("#")) continue;

    const tokens = line.split(/\s+/);
    if (tokens.length < 3) continue;

    const cmd = tokens[0].toUpperCase();

    if (cmd === "BPM") {
      const bar = Number.parseInt(tokens[1], 10);
      const tick = readTick(tokens[2]);
      const bpmVal = Number.parseFloat(tokens[3]);
      if (!Number.isNaN(bar) && tick !== undefined && !Number.isNaN(bpmVal)) {
        const timing = (bar + tickRatio(tick, resolution)) * 4;
        rawBpmEvents.push({ tick: BigInt(bar) * resolution + tick, timing, bpm: bpmVal });
      }
      continue;
    }

    if (cmd === "MET") {
      const bar = Number.parseInt(tokens[1], 10);
      const tick = readTick(tokens[2]);
      const beats = Number.parseInt(tokens[3], 10);
      if (!Number.isNaN(bar) && tick !== undefined && !Number.isNaN(beats)) {
        const timing = (bar + tickRatio(tick, resolution)) * 4;
        divisorEvents.push({ timing, divisor: beats });
      }
      continue;
    }

    const bar = Number.parseInt(tokens[1], 10);
    const tick = readTick(tokens[2]);
    if (Number.isNaN(bar) || tick === undefined) continue;

    const timing = (bar + tickRatio(tick, resolution)) * 4;
    const positionInMeasure = Number(tick * 512n / resolution);

    const absolute = BigInt(bar) * resolution + tick;
    const anchor = (button: ButtonPosition) => absolute * 8n + BigInt(button - 1);
    const isChain = cmd.startsWith("CN");
    // 本地补丁：BX 同时带有 BREAK 和 EX。
    const isBreak = cmd.startsWith("BR") || cmd.startsWith("BX");
    const isEx = cmd.startsWith("EX") || cmd.startsWith("BX");

    const mainType = cmd.substring(2);
    const recordIndex = sourceNoteIndex;
    if (RECORD_COMMANDS.has(mainType)) sourceNoteIndex++;

    if (mainType === "HLD") {
      const rawPos = Number.parseInt(tokens[3], 10);
      const durationTicks = readTick(tokens[4]);
      if (!Number.isNaN(rawPos) && durationTicks !== undefined) {
        const pos = getButtonPosition(rawPos);
        const duration = tickRatio(durationTicks * 4n, resolution);

        const holdStart: HoldStartNote = {
          position: pos,
          timing,
          timingMs: 0,
          type: "hold-start",
          measure: bar,
          positionInMeasure,
          scale: 1,
          bpm: initialBpm,
          duration,
          isHoldStart: true,
          isEx,
          isBreakHold: isBreak,
        };
        holdStart.sourceNoteIndex = recordIndex;
        append(holdStart, absolute);
        holds.set(holdStart, durationTicks);

        const endTiming = timing + duration;
        const endTick = tick + durationTicks;
        const endBar = bar + Number(endTick / resolution);
        const endPositionInMeasure = Number((endTick % resolution) * 512n / resolution);

        const holdEnd: HoldEndNote = {
          position: pos,
          timing: endTiming,
          timingMs: 0,
          type: "hold-end",
          measure: endBar,
          positionInMeasure: endPositionInMeasure,
          scale: 1,
          bpm: initialBpm,
          holdStartTiming: timing,
          isHoldEnd: true,
          isEx,
          isBreakHold: isBreak,
        };
        append(holdEnd, absolute + durationTicks);
      }
    } else if (mainType === "STR" || mainType === "TAP") {
      const rawPos = Number.parseInt(tokens[3], 10);
      if (!Number.isNaN(rawPos)) {
        const pos = getButtonPosition(rawPos);
        const slideNote = createSlideNote({
          position: pos,
          timing,
          measure: bar,
          positionInMeasure,
          bpm: initialBpm,
          isStartBreak: isBreak,
          isEx,
        });
        slideNote.sourceNoteIndex = recordIndex;
        slideNote.hasTapHead = mainType === "TAP";
        owners.set(anchor(pos), slideNote);
        append(slideNote, absolute);
        windows.set(slideNote, []);
      }
    } else if (SLIDE_COMMANDS.has(mainType)) {
      const rawStartPos = Number.parseInt(tokens[3], 10);
      const delayTicks = readTick(tokens[4]);
      const durationTicks = readTick(tokens[5]);
      const rawEndPos = Number.parseInt(tokens[6], 10);

      if (
        !Number.isNaN(rawStartPos) &&
        delayTicks !== undefined &&
        durationTicks !== undefined &&
        !Number.isNaN(rawEndPos)
      ) {
        const startPos = getButtonPosition(rawStartPos);
        const endPos = getButtonPosition(rawEndPos);
        const slideSegments = createSlideSegments(mainType, startPos, endPos);
        if (!slideSegments) continue;

        const duration = tickRatio(durationTicks * 4n, resolution);

        if (isChain) {
          // 接续滑段必须从前一段的终点和实际结束 tick 开始。
          let parentSlide: SlideNote | null = null;
          let parentPathIndex = -1;
          for (let idx = slideNotesList.length - 1; idx >= 0; idx--) {
            const s = slideNotesList[idx];
            const paths = s.allSlideSegments ?? [s.slideSegments];
            for (let pathIndex = paths.length - 1; pathIndex >= 0; pathIndex--) {
              const path = paths[pathIndex];
              const lastSegment = path[path.length - 1];
              if (!lastSegment || lastSegment.endPos !== startPos) continue;

              const interval = windows.get(s)![pathIndex];
              if (interval.start + interval.delay + interval.length === absolute) {
                parentSlide = s;
                parentPathIndex = pathIndex;
                break;
              }
            }

            if (parentSlide) break;
          }

          if (parentSlide && parentPathIndex >= 0) {
            const interval = windows.get(parentSlide)![parentPathIndex];
            interval.length += durationTicks;
            const allSlideSegments = parentSlide.allSlideSegments ?? [parentSlide.slideSegments];
            allSlideSegments[parentPathIndex].push(...slideSegments);
            parentSlide.allSlideSegments = allSlideSegments;
            parentSlide.slideSegments = allSlideSegments[0];

            if (parentSlide.allDurations) {
              parentSlide.allDurations[parentPathIndex] = tickRatio(interval.length * 4n, resolution);
              parentSlide.duration = parentSlide.allDurations[0] ?? parentSlide.duration;
            }
            if (parentSlide.allCustomLengths) {
              parentSlide.allCustomLengths[parentPathIndex] = null;
            }
            parentSlide.isSplitSlide = allSlideSegments.length > 1;
            if (isEx) parentSlide.isEx = true;
          }
        } else {
          // 首段滑道：同轨同时间有头部就挂成新分支（支持同头多路径），否则当无头 Slide 处理
          const parentSlide = owners.get(anchor(startPos));

          const interval = { start: absolute, delay: delayTicks, length: durationTicks };
          if (parentSlide) {
            windows.get(parentSlide)!.push(interval);
            const isFirstPath = parentSlide.slideSegments.length === 0;
            if (isFirstPath) {
              slideNotesList.push(parentSlide);
              parentSlide.slideSegments = slideSegments;
              parentSlide.duration = duration;
            }
            if (parentSlide.allSlideSegments) {
              parentSlide.allSlideSegments.push(slideSegments);
            }
            if (parentSlide.allDurations) {
              parentSlide.allDurations.push(duration);
            }
            if (parentSlide.allCustomLengths) {
              parentSlide.allCustomLengths.push(null);
            }
            if (parentSlide.allSlideBreaks) {
              parentSlide.allSlideBreaks.push(isBreak);
            } else {
              parentSlide.allSlideBreaks = [isBreak];
            }
            parentSlide.isSplitSlide = (parentSlide.allSlideSegments?.length ?? 1) > 1;
          } else {
            const headlessSlide = createSlideNote({
              position: startPos,
              timing,
              measure: bar,
              positionInMeasure,
              bpm: initialBpm,
              isStartBreak: false,
              isEx,
              isHeadless: true,
            });
            headlessSlide.slideSegments = slideSegments;
            headlessSlide.allSlideSegments = [slideSegments];
            headlessSlide.duration = duration;
            headlessSlide.allDurations = [duration];
            headlessSlide.allCustomLengths = [null];
            headlessSlide.allSlideBreaks = [isBreak];
            headlessSlide.sourceNoteIndex = recordIndex;
            append(headlessSlide, absolute);
            windows.set(headlessSlide, [interval]);
            slideNotesList.push(headlessSlide);
          }
        }
      }
    } else if (mainType === "TTP") {
      const rawPos = Number.parseInt(tokens[3], 10);
      const region = tokens[4].toUpperCase();
      const hasFirework = Number.parseInt(tokens[5], 10) === 1;
      if (!Number.isNaN(rawPos)) {
        const touchPosStr = region === "C" ? "C" : `${region}${rawPos + 1}`;
        if (isTouchPosition(touchPosStr)) {
          const touchNote: TouchNote = {
            position: touchPosStr,
            timing,
            timingMs: 0,
            type: "touch",
            measure: bar,
            positionInMeasure,
            scale: 1,
            bpm: initialBpm,
            hasFirework,
          };
          touchNote.sourceNoteIndex = recordIndex;
          append(touchNote, absolute);
        }
      }
    } else if (mainType === "THO") {
      const rawPos = Number.parseInt(tokens[3], 10);
      const durationTicks = readTick(tokens[4]);
      const region = tokens[5].toUpperCase();
      const hasFirework = Number.parseInt(tokens[6], 10) === 1;
      if (!Number.isNaN(rawPos) && durationTicks !== undefined) {
        const touchPosStr = region === "C" ? "C" : `${region}${rawPos + 1}`;
        if (isTouchPosition(touchPosStr)) {
          const duration = tickRatio(durationTicks * 4n, resolution);

          const touchHoldStart: TouchHoldStartNote = {
            position: touchPosStr,
            timing,
            timingMs: 0,
            type: "touch-hold-start",
            measure: bar,
            positionInMeasure,
            scale: 1,
            bpm: initialBpm,
            duration,
            durationMs: 0,
            hasFirework,
            isHoldStart: true,
          };
          touchHoldStart.sourceNoteIndex = recordIndex;
          append(touchHoldStart, absolute);
          holds.set(touchHoldStart, durationTicks);

          const endTiming = timing + duration;
          const endTick = tick + durationTicks;
          const endBar = bar + Number(endTick / resolution);
          const endPositionInMeasure = Number((endTick % resolution) * 512n / resolution);

          const touchHoldEnd: TouchHoldEndNote = {
            position: touchPosStr,
            timing: endTiming,
            timingMs: 0,
            type: "touch-hold-end",
            measure: endBar,
            positionInMeasure: endPositionInMeasure,
            scale: 1,
            bpm: initialBpm,
            holdStartTiming: timing,
            hasFirework,
            isHoldEnd: true,
          };
          append(touchHoldEnd, absolute + durationTicks);
        }
      }
    }
  }

  // 本地补丁：没有滑道的头部按原始形状保留为独立 Tap。
  for (const [index, note] of notes.entries()) {
    if (note.type !== "slide" || note.isHeadless || note.slideSegments.length) continue;
    const { position, timing, timingMs, measure, positionInMeasure, scale, bpm, isEx, sourceNoteIndex } = note;
    notes[index] = {
      type: note.isStartBreak ? "break" : "tap",
      position, timing, timingMs, measure, positionInMeasure, scale, bpm, isEx, sourceNoteIndex,
      isStar: !note.hasTapHead, isSpinningStar: false,
    } satisfies TapNote;
    ticks.set(notes[index], ticks.get(note)!);
  }

  if (rawBpmEvents.length === 0) {
    rawBpmEvents.push({ tick: 0n, timing: 0, bpm: initialBpm });
  }
  rawBpmEvents.sort((a, b) => a.tick < b.tick ? -1 : a.tick > b.tick ? 1 : 0);

  for (const raw of rawBpmEvents) {
    bpmEvents.push({ timing: raw.timing, bpm: raw.bpm });
  }

  const clock = makeMa2Clock(resolution, rawBpmEvents);
  for (const note of notes) {
    const start = ticks.get(note)!;
    const point = clock.at(start);
    note.timingMs = point.ms;
    note.bpm = point.bpm;
    if (note.type === "slide") {
      const paths = windows.get(note)!;
      note.allDelayMs = paths.map(path => clock.span(path.start, path.delay));
      note.allDurationMs = paths.map(path => clock.span(path.start + path.delay, path.length));
      note.delayMs = note.allDelayMs[0] ?? 0;
      note.durationMs = note.allDurationMs[0] ?? 0;
    }
    if (note.type === "hold-start" || note.type === "touch-hold-start") {
      note.durationMs = clock.span(start, holds.get(note)!);
    }
  }

  const firstBpm = bpmEvents[0]?.bpm || initialBpm;

  for (const note of notes) {
    note.measure += 1;
    note.timing += 4;

    if ("holdStartTiming" in note && note.holdStartTiming !== undefined) {
      if (note.type === "hold-end") {
        (note as HoldEndNote).holdStartTiming += 4;
      } else if (note.type === "touch-hold-end") {
        (note as TouchHoldEndNote).holdStartTiming += 4;
      }
    }
  }

  for (const event of bpmEvents) {
    event.timing += 4;
  }
  bpmEvents.unshift({ timing: 0, bpm: firstBpm });

  for (const event of divisorEvents) {
    event.timing += 4;
  }
  divisorEvents.unshift({ timing: 0, divisor: 4 });
  divisorEvents.sort((a, b) => a.timing - b.timing);

  const availableDifficulties: AvailableDifficulties = { [difficulty]: true };

  const level: ChartLevels = {};
  const designers: ChartDesigners = {};
  level[`lv_${difficulty}` as keyof ChartLevels] = playLevel;
  designers[`des_${difficulty}` as keyof ChartDesigners] = designer;

  let maxMeasure = 0;
  for (const note of notes) {
    if (note.measure > maxMeasure) {
      maxMeasure = note.measure;
    }
  }

  return {
    bpm: firstBpm,
    title,
    artist,
    designer,
    level,
    designers,
    difficulty,
    availableDifficulties,
    measures: maxMeasure + 2,
    notes,
    bpmEvents,
    divisorEvents,
  };
}
