import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { PlayLocalLibrary } from "@/client/game/play-local-library";
import { listSavedPlayLocalSongs, readSavedPlayLocalSong, removeSavedPlayLocalSong, savePlayLocalSong } from "@/client/game/play-local-storage";

vi.mock("@/client/game/play-local-storage", () => ({
  PLAY_LOCAL_SAVED_LIMITS: { songs: 8, bytes: 128 * 1024 * 1024 },
  listSavedPlayLocalSongs: vi.fn(),
  readSavedPlayLocalSong: vi.fn(),
  removeSavedPlayLocalSong: vi.fn(),
  savePlayLocalSong: vi.fn(),
}));

const maidata = (title = "Moon Signal") => new File([
  `&title=${title}\n&first=0.25\n&lv_4=11+\n&inote_4=(120){4}1,2,E\n&inote_5=(120){4}E\n&inote_6=(120){4}4,E`,
], "maidata.txt");
const wav = () => {
  const bytes = new Uint8Array(44 + 16_000).fill(128, 44);
  for (const [offset, tag] of [[0, "RIFF"], [8, "WAVEfmt "], [36, "data"]] as const) bytes.set(new TextEncoder().encode(tag), offset);
  const header = new DataView(bytes.buffer);
  for (const [offset, value] of [[4, bytes.length - 8], [16, 16], [24, 8000], [28, 8000], [40, 16_000]]) header.setUint32(offset, value, true);
  for (const [offset, value] of [[20, 1], [22, 1], [32, 1], [34, 8]]) header.setUint16(offset, value, true);
  return new File([bytes], "track.wav", { type: "audio/wav" });
};
const looseInput = () => screen.getByLabelText<HTMLInputElement>("Choose song files");
const choose = (input: HTMLInputElement, files: File[]) => fireEvent.change(input, { target: { files } });

beforeEach(() => {
  window.history.replaceState(null, "", "/en/play/local");
  for (const method of [listSavedPlayLocalSongs, readSavedPlayLocalSong, removeSavedPlayLocalSong, savePlayLocalSong]) vi.mocked(method).mockReset();
  vi.mocked(listSavedPlayLocalSongs).mockResolvedValue([]);
});
afterEach(() => { vi.unstubAllGlobals(); });

test("file fallback lists valid slots and emits only upon an explicit difficulty click", async () => {
  const onSelect = vi.fn();
  const user = userEvent.setup();
  const score = maidata(), audio = wav();
  render(<PlayLocalLibrary onSelect={onSelect} />);
  expect(screen.getByText(/Nothing is uploaded/)).toBeTruthy();
  await user.upload(looseInput(), [score, audio]);
  const expert = await screen.findByRole("button", { name: "Play EXPERT · 11+" });
  expect(screen.getByRole("heading", { name: "Moon Signal" })).toBeTruthy();
  expect(screen.getByRole("button", { name: "Play Re:MASTER" })).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Play MASTER" })).toBeNull();
  expect(screen.getByText("Empty or unsupported difficulties are hidden.")).toBeTruthy();
  expect(onSelect).not.toHaveBeenCalled();
  await user.click(expert);
  await user.click(screen.getByRole("button", { name: "Play Re:MASTER" }));
  expect(onSelect).toHaveBeenCalledTimes(2);
  const selection = onSelect.mock.calls[0][0];
  expect(selection.identity).toMatchObject({ chartId: expect.stringMatching(/^local-/), versionId: expect.stringMatching(/^local-/), difficulty: 4, title: "Moon Signal" });
  expect(selection.files.maidata).toBe(score);
  expect(selection.files.audio).toBe(audio);
  expect(onSelect.mock.calls[1][0].identity).toEqual({ ...selection.identity, difficulty: 6 });
});

test("uses folder paths from a browser directory input when the native API is absent", async () => {
  render(<PlayLocalLibrary onSelect={vi.fn()} />);
  const folder = screen.getByLabelText<HTMLInputElement>("Choose song folder");
  expect(folder.hasAttribute("webkitdirectory")).toBe(true);
  const score = new File(["&title=Fixture\n&first=0\n&inote_4=(120){4}1,2,E"], "maidata.txt");
  choose(folder, [score, wav()].map(file => Object.defineProperty(file, "webkitRelativePath", { value: `set/song/${file.name}` })));
  expect(await screen.findByRole("heading", { name: "Fixture" })).toBeTruthy();
  expect(screen.getByRole("button", { name: "Play EXPERT" })).toBeTruthy();
});

test("native folder picker is called only on click, with read-only access and no extra permission call", async () => {
  const user = userEvent.setup();
  const files = [maidata("Native Song"), wav()];
  const requestPermission = vi.fn();
  const pickFolder = vi.fn(async () => ({ kind: "directory", name: "song", requestPermission, async *values() {
    for (const file of files) yield { kind: "file", name: file.name, getFile: async () => file, requestPermission };
  } }));
  vi.stubGlobal("showDirectoryPicker", pickFolder);
  const onSelect = vi.fn();
  render(<PlayLocalLibrary onSelect={onSelect} />);
  const button = await screen.findByRole("button", { name: "Choose song folder" });
  expect(pickFolder).not.toHaveBeenCalled();
  await user.click(button);
  expect(pickFolder).toHaveBeenCalledExactlyOnceWith({ mode: "read" });
  expect(requestPermission).not.toHaveBeenCalled();
  expect(await screen.findByRole("heading", { name: "Native Song" })).toBeTruthy();
  expect(onSelect).not.toHaveBeenCalled();
});

test("keeps the chart on native cancel and offers file fallback on denial without requesting again", async () => {
  const user = userEvent.setup();
  const picker = vi.fn().mockRejectedValueOnce(new DOMException("cancel", "AbortError"))
    .mockRejectedValueOnce(new DOMException("deny", "NotAllowedError"));
  vi.stubGlobal("showDirectoryPicker", picker);
  render(<PlayLocalLibrary onSelect={vi.fn()} />);
  choose(looseInput(), [maidata(), wav()]);
  await screen.findByRole("heading", { name: "Moon Signal" });
  await user.click(screen.getByRole("button", { name: "Choose song folder" }));
  expect(await screen.findByRole("heading", { name: "Moon Signal" })).toBeTruthy();
  expect(screen.queryByRole("alert")).toBeNull();
  await user.click(screen.getByRole("button", { name: "Choose song folder" }));
  expect((await screen.findByRole("alert")).textContent).toMatch(/couldn’t read the folder/);
  expect(looseInput()).toBeTruthy();
  expect(picker).toHaveBeenCalledTimes(2);
});

test("rejects a replacement lacking audio instead of reusing the previous chart", async () => {
  render(<PlayLocalLibrary onSelect={vi.fn()} />);
  choose(looseInput(), [maidata(), wav()]);
  expect(await screen.findByRole("heading", { name: "Moon Signal" })).toBeTruthy();
  choose(looseInput(), [maidata("Missing Audio")]);
  expect((await screen.findByRole("alert")).textContent).toMatch(/No supported audio file/);
  expect(screen.queryByRole("button", { name: /Play EXPERT/ })).toBeNull();
  choose(looseInput(), [maidata("Reselected"), wav()]);
  expect(await screen.findByRole("heading", { name: "Reselected" })).toBeTruthy();
});

test("a late folder result cannot replace a newer loose-file choice", async () => {
  const user = userEvent.setup();
  let finish!: (error: DOMException) => void;
  const pickFolder = vi.fn(() => new Promise((_, reject) => { finish = reject; }));
  vi.stubGlobal("showDirectoryPicker", pickFolder);
  render(<PlayLocalLibrary onSelect={vi.fn()} />);
  await user.click(await screen.findByRole("button", { name: "Choose song folder" }));
  expect(await screen.findByText("Checking local files…")).toBeTruthy();
  choose(looseInput(), [maidata("Current"), wav()]);
  expect(await screen.findByRole("heading", { name: "Current" })).toBeTruthy();
  finish(new DOMException("late denial", "NotAllowedError"));
  await waitFor(() => expect(screen.getByRole("heading", { name: "Current" })).toBeTruthy());
  expect(screen.queryByRole("alert")).toBeNull();
});

test("saves only the approved files on click, reopens them after remount, and removes only one song", async () => {
  const user = userEvent.setup();
  const onSelect = vi.fn();
  const first = { id: 1, title: "Moon Signal", bytes: 17 };
  const second = { id: 2, title: "Another Song", bytes: 20 };
  const score = maidata(), audio = wav();
  const save = vi.mocked(savePlayLocalSong).mockResolvedValue(first);
  vi.mocked(readSavedPlayLocalSong).mockResolvedValue({ maidata: score, audio });
  vi.mocked(removeSavedPlayLocalSong).mockResolvedValue(undefined);
  const { unmount } = render(<PlayLocalLibrary onSelect={onSelect} />);
  choose(looseInput(), [score, audio, new File(["extras"], "readme.txt")]);
  await screen.findByRole("button", { name: /Play EXPERT/ });
  expect(save).not.toHaveBeenCalled();
  expect(onSelect).not.toHaveBeenCalled();
  await user.click(await screen.findByRole("button", { name: "Save on this device" }));
  expect(save).toHaveBeenCalledExactlyOnceWith("Moon Signal", { maidata: score, audio });
  await screen.findByRole("button", { name: "Open Moon Signal" });
  expect(screen.queryByRole("button", { name: "Save on this device" })).toBeNull();
  expect(onSelect).not.toHaveBeenCalled();
  unmount();
  vi.mocked(listSavedPlayLocalSongs).mockResolvedValue([second, first]);
  render(<PlayLocalLibrary onSelect={onSelect} />);
  expect(vi.mocked(readSavedPlayLocalSong)).not.toHaveBeenCalled();
  await user.click(await screen.findByRole("button", { name: "Open Moon Signal" }));
  const expert = await screen.findByRole("button", { name: "Play EXPERT · 11+" });
  expect(readSavedPlayLocalSong).toHaveBeenCalledExactlyOnceWith(1);
  expect(onSelect).not.toHaveBeenCalled();
  await user.click(expert);
  expect(onSelect.mock.calls[0][0].identity).toMatchObject({ chartId: "local-chart-saved-1", versionId: "local-version-saved-1", difficulty: 4 });
  expect(onSelect.mock.calls[0][0].files).toEqual({ maidata: score, audio });
  await user.click(screen.getByRole("button", { name: "Remove Moon Signal" }));
  await waitFor(() => expect(screen.queryByRole("button", { name: "Open Moon Signal" })).toBeNull());
  expect(removeSavedPlayLocalSong).toHaveBeenCalledExactlyOnceWith(1);
  expect(screen.getByRole("button", { name: "Open Another Song" })).toBeTruthy();
  expect(screen.queryByRole("button", { name: /Play EXPERT/ })).toBeNull();
});

test("re-inspects stored original files rather than trusting the saved title or previous difficulty list", async () => {
  const user = userEvent.setup();
  vi.mocked(listSavedPlayLocalSongs).mockResolvedValue([{ id: 1, title: "Moon Signal", bytes: 17 }]);
  vi.mocked(readSavedPlayLocalSong).mockResolvedValue({ maidata: maidata("&broken"), audio: new File(["bad"], "track.wav") });
  const onSelect = vi.fn();
  render(<PlayLocalLibrary onSelect={onSelect} />);
  await user.click(await screen.findByRole("button", { name: "Open Moon Signal" }));
  expect((await screen.findByRole("alert")).textContent).toMatch(/damaged/);
  expect(screen.queryByRole("button", { name: /Play EXPERT/ })).toBeNull();
  expect(onSelect).not.toHaveBeenCalled();
});

test("temporary playback remains usable if IndexedDB is unavailable or a save exceeds quota", async () => {
  const user = userEvent.setup();
  const onSelect = vi.fn();
  vi.mocked(listSavedPlayLocalSongs).mockRejectedValueOnce(new DOMException("denied", "SecurityError"));
  const { unmount } = render(<PlayLocalLibrary onSelect={onSelect} />);
  await screen.findByText(/Local storage is unavailable/);
  choose(looseInput(), [maidata(), wav()]);
  await user.click(await screen.findByRole("button", { name: /Play EXPERT/ }));
  expect(screen.queryByRole("button", { name: "Save on this device" })).toBeNull();
  expect(onSelect).toHaveBeenCalledTimes(1);
  unmount();
  vi.mocked(savePlayLocalSong).mockRejectedValueOnce(new DOMException("full", "QuotaExceededError"));
  render(<PlayLocalLibrary onSelect={onSelect} />);
  choose(looseInput(), [maidata(), wav()]);
  await user.click(await screen.findByRole("button", { name: "Save on this device" }));
  expect((await screen.findByRole("alert")).textContent).toMatch(/not enough room/);
  await user.click(screen.getByRole("button", { name: /Play EXPERT/ }));
  expect(onSelect).toHaveBeenCalledTimes(2);
});
