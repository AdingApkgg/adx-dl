import { act, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, test, vi } from "vitest";
import type { startPlayCalibrationAudio } from "@/client/game/play-calibration-audio";
import type { PlayChartProfile } from "@/client/game/play-chart-profile";
import { DEFAULT_PLAY_SETTINGS } from "@/client/game/play-storage";
import { PlayTuning } from "@/client/game/play-tuning";

const calibration = vi.hoisted(() => ({ start: vi.fn<typeof startPlayCalibrationAudio>(), stop: vi.fn(), tap: vi.fn() }));
vi.mock("@/client/game/play-calibration-audio", () => ({ startPlayCalibrationAudio: calibration.start }));

afterEach(() => vi.resetAllMocks());

const settings = { ...DEFAULT_PLAY_SETTINGS, offsetMs: 42, volume: 73, judgeA: 1 };

function startTake() {
  calibration.start.mockReturnValue({ stop: calibration.stop, tap: calibration.tap });
  const apply = vi.fn();
  const component = render(<PlayTuning settings={settings} profile={null} onApplyOffset={apply} onProfileChange={vi.fn()} />);
  fireEvent.click(screen.getByRole("button", { name: "开始校准" }));
  const events = calibration.start.mock.calls[0]?.[0];
  if (!events) throw new Error("Expected calibration to start");
  return { component, events, apply };
}

function ProfileControls({ onProfileChange }: { onProfileChange: (profile: PlayChartProfile | null) => void }) {
  const [profile, setProfile] = useState<PlayChartProfile | null>(null);
  return <PlayTuning settings={settings} profile={profile} onApplyOffset={vi.fn()} onProfileChange={next => {
    onProfileChange(next);
    setProfile(next);
  }} />;
}

describe("play tuning", () => {
  test("keeps independently scoped edits and inherited zero values", () => {
    const spy = vi.fn();
    render(<ProfileControls onProfileChange={spy} />);
    expect(screen.queryByRole("slider")).toBeNull();
    fireEvent.click(screen.getByRole("checkbox", { name: "覆盖音乐音量" }));
    expect(spy).toHaveBeenLastCalledWith({ volume: 73 });
    fireEvent.change(screen.getByRole("slider", { name: "音乐音量" }), { target: { value: "0" } });
    expect(spy).toHaveBeenLastCalledWith({ volume: 0 });
    fireEvent.click(screen.getByRole("checkbox", { name: "覆盖音频偏移" }));
    expect(spy).toHaveBeenLastCalledWith({ volume: 0, offsetMs: 42 });
    fireEvent.click(screen.getByRole("checkbox", { name: "覆盖音频偏移" }));
    expect(spy).toHaveBeenLastCalledWith({ volume: 0 });
    fireEvent.click(screen.getByRole("button", { name: "清除谱面覆盖" }));
    expect(spy).toHaveBeenLastCalledWith(null);
  });

  test("only capture focused supported keys, ignore repeats, and await explicit confirmation", () => {
    const { events, apply } = startTake();
    act(() => events.onReady());
    const tap = screen.getByRole("button", { name: "跟拍" });
    expect(document.activeElement).toBe(tap);
    fireEvent.keyDown(document.body, { key: "Enter" });
    screen.getByRole("button", { name: "取消校准" }).focus();
    fireEvent.keyDown(tap, { key: "Enter" });
    tap.focus();
    fireEvent.keyDown(tap, { key: "Enter", repeat: true });
    fireEvent.keyDown(tap, { key: "Tab" });
    fireEvent.pointerDown(tap, { button: 1, isPrimary: true });
    fireEvent.pointerDown(tap, { button: 0, isPrimary: false });
    fireEvent.pointerDown(tap, { button: 0, isPrimary: true });
    fireEvent.keyDown(tap, { key: " " });
    expect(calibration.tap.mock.calls.map(([, input]) => input)).toEqual(["pointer", "keyboard"]);
    act(() => events.onFinish({ kind: "result", offsetMs: -31, used: 14 }, "timestamp"));
    expect(apply).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "应用到全局偏移" }));
    expect(apply).toHaveBeenCalledOnce();
    expect(apply).toHaveBeenCalledWith(-31);
  });

  test("distinguishes rejected takes and approximate results", () => {
    const { events, apply } = startTake();
    act(() => events.onReady());
    act(() => events.onTap(2));
    expect(screen.getByText("已采集 2 / 16 拍")).toBeTruthy();
    act(() => events.onFinish({ kind: "rejected", reason: "samples" }, "timestamp"));
    expect(screen.getByRole("status").textContent).toContain("有效采样未覆盖整段测试");
    expect(screen.queryByRole("button", { name: "应用到全局偏移" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "再测一次" }));
    const next = calibration.start.mock.calls[1]?.[0];
    if (!next) throw new Error("Expected a new take");
    act(() => next.onReady());
    act(() => next.onFinish({ kind: "result", offsetMs: 0, used: 14 }, "latency"));
    expect(screen.getByRole("status").textContent).toContain("结果仅供参考");
    expect(apply).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "应用到全局偏移" }));
    expect(apply).toHaveBeenCalledOnce();
    expect(apply).toHaveBeenCalledWith(0);
    expect(screen.queryByRole("button", { name: "应用到全局偏移" })).toBeNull();
  });

  test("reports an interrupted take and does not offer to apply it", () => {
    const { events, apply } = startTake();
    act(() => events.onReady());
    act(() => events.onError("interrupted"));
    expect(screen.getByRole("status").textContent).toContain("校准已中断");
    expect(screen.queryByRole("button", { name: "应用到全局偏移" })).toBeNull();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "再测一次" }));
    expect(apply).not.toHaveBeenCalled();
  });

  test("stops a pending take on unmount and can cancel without applying", () => {
    const { component, events, apply } = startTake();
    fireEvent.click(screen.getByRole("button", { name: "取消校准" }));
    expect(calibration.stop).toHaveBeenCalledOnce();
    expect(apply).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "再测一次" }));
    act(() => events.onReady());
    act(() => events.onFinish({ kind: "result", offsetMs: 99, used: 15 }, "timestamp"));
    expect(screen.queryByRole("button", { name: "跟拍" })).toBeNull();
    expect(screen.queryByRole("button", { name: "应用到全局偏移" })).toBeNull();
    component.unmount();
    expect(calibration.stop).toHaveBeenCalledTimes(2);
  });
});
