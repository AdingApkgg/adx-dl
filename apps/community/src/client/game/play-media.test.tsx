import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server.edge";
import { m } from "@/paraglide/messages.js";
import { type PlayMedia, PlayMediaControls } from "./play-media";

function renderControls(recording: PlayMedia["recording"], overrides: Partial<PlayMedia> = {}) {
  const noop = () => {};
  const media: PlayMedia = {
    enabled: false, canOpenMirror: false, supported: true, recording, mirror: "open", downloadFailed: false,
    startRecording: noop, stopRecording: noop, downloadRecording: noop, discardRecording: noop,
    openMirror: noop, closeMirror: noop,
    ...overrides,
  };
  const html = renderToStaticMarkup(<PlayMediaControls media={media} />);
  const buttons: { label: string; disabled: boolean }[] = [];
  new HTMLRewriter().on("button", {
    element(el) { buttons.push({ label: "", disabled: el.hasAttribute("disabled") }); },
    text(chunk) { buttons[buttons.length - 1]!.label += chunk.text; },
  }).transform(html);
  return { html, buttons };
}

describe("media controls on the result screen", () => {
  test("does not render a fieldset for idle despite an unsupported recorder or stale mirror state", () => {
    expect(renderControls({ status: "idle" }, { supported: false }).html).toBe("");
  });

  test("keeps stop and finalizing status but drops mirror controls", () => {
    const recording = renderControls({ status: "recording", audio: true });
    const stopping = renderControls({ status: "stopping" });
    expect(recording.buttons).toEqual([{ label: m.play_media_stop(), disabled: false }]);
    expect(stopping.buttons).toEqual([{ label: m.play_media_stop(), disabled: true }]);
    expect(stopping.html).toContain(m.play_media_stopping());
  });

  test("retains ready actions and download failures", () => {
    const { buttons, html } = renderControls({ status: "ready", blob: new Blob(["clip"]), audio: true, limit: true }, { downloadFailed: true });
    expect(buttons).toEqual([
      { label: m.play_media_download(), disabled: false },
      { label: m.play_media_discard(), disabled: false },
    ]);
    expect(html).toContain(m.play_media_ready());
    expect(html).toContain(m.play_media_limit());
    expect(html).toContain('role="alert"');
  });

  test("shows encoder errors without offering to recapture or printing a stale mirror error", () => {
    const { buttons, html } = renderControls({ status: "error", reason: "size" }, { mirror: "failed" });
    expect(buttons).toHaveLength(0);
    expect(html).toContain(m.play_media_size());
    expect(html).not.toContain(m.play_media_mirror_failed());
  });

  test("keeps capture and mirror buttons available when enabled", () => {
    const { buttons } = renderControls({ status: "idle" }, { enabled: true, canOpenMirror: true, mirror: "closed" });
    expect(buttons).toEqual([
      { label: m.play_media_record(), disabled: false },
      { label: m.play_media_mirror_open(), disabled: false },
    ]);
  });
});
