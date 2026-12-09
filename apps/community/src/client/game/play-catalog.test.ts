import { describe, expect, test } from "bun:test";
import type { ChartDifficultySummary, PublicChartDto, PublicChartsPageDto } from "@/shared/charts";
import { fetchPlayCatalogPage, isCurrentPlaySetItem, pickPlayCatalogSong, playableCatalogSong } from "./play-catalog-data";

const slot = (difficulty: ChartDifficultySummary["difficulty"], changes: Partial<ChartDifficultySummary> = {}): ChartDifficultySummary => ({
  difficulty, previewSupported: true, noteCount: 20, durationMs: 3000, level: "12+", ...changes,
});
function chart(id: string, rows: ChartDifficultySummary[] = [slot(4)]): PublicChartDto {
  return {
    id: `internal-${id}`, publicId: id, versionId: "12345678-1234-4123-8123-123456789abc", ordinal: 1,
    title: `Song ${id}`, artist: "Artist", releaseNote: "", publishedAt: "", updatedAt: "", description: "", credits: "", tags: [],
    sourceSize: 1000, author: null,
    summary: { title: "", artist: "", maidataMd5Base64: "", warnings: [], hasCover: false, audio: { mime: "audio/mpeg", size: 900 }, difficulties: rows },
  };
}

describe("playable public catalog", () => {
  test("only offers positive playable slots with audio, canonical scope and a usable title", () => {
    const dto = chart("1", [slot(6), slot(4, { noteCount: 0 }), slot(2, { previewSupported: false }), slot(1), slot(3, { durationMs: null }), slot(5, { noteCount: null })]);
    expect(playableCatalogSong(dto)?.slots.map(({ item }) => item.difficulty)).toEqual([1, 6]);
    expect(playableCatalogSong(dto, 6)?.slots.map(({ item }) => item.difficulty)).toEqual([6]);
    expect(playableCatalogSong(dto, 4)).toBeNull();
    expect(playableCatalogSong({ ...dto, summary: { ...dto.summary, audio: null } })).toBeNull();
    expect(playableCatalogSong({ ...dto, summary: { ...dto.summary, audio: { mime: "audio/mpeg", size: 0 } } })).toBeNull();
    expect(playableCatalogSong({ ...dto, publicId: "01" })).toBeNull();
    expect(playableCatalogSong({ ...dto, versionId: "latest" })).toBeNull();
    expect(playableCatalogSong({ ...dto, title: "  " })).toBeNull();
  });

  test("offers charts with FLAC and still rejects audio past the size limit", () => {
    const dto = chart("1");
    const withAudio = (size: number) => ({ ...dto, summary: { ...dto.summary, audio: { mime: "audio/flac", size } } });
    expect(playableCatalogSong(withAudio(473))?.slots.map(({ item }) => item.difficulty)).toEqual([4]);
    expect(playableCatalogSong(withAudio(33_554_433))).toBeNull();
  });

  test("builds the existing public search request and preserves cursor on empty playable pages", async () => {
    const signal = new AbortController().signal;
    const page: PublicChartsPageDto = { items: [chart("1", [slot(5)])], nextCursor: "more" };
    const response = await fetchPlayCatalogPage(async (cursor, limit, filters, seenSignal) => {
      expect(cursor).toBe("current");
      expect(limit).toBe(20);
      expect(filters).toEqual({ q: "song", sort: "title", difficulty: 4, preview: true });
      expect(seenSignal).toBe(signal);
      return page;
    }, { q: "  song ", sort: "title", difficulty: 4 }, "current", signal);
    expect(response).toEqual({ songs: [], nextCursor: "more" });
    const mixed = await fetchPlayCatalogPage(async () => ({ items: [chart("3"), chart("1"), chart("3")], nextCursor: null }), { q: "", sort: "title" });
    expect(mixed.songs.map(song => song.chart.publicId)).toEqual(["3", "1"]);
  });

  test("random weighs shown songs equally; stale versions and wrong difficulty are not current", () => {
    const first = playableCatalogSong(chart("1", [slot(1), slot(4), slot(6)]));
    const second = playableCatalogSong(chart("2", [slot(5)]));
    if (!first || !second) throw new Error("fixture must be playable");
    expect(pickPlayCatalogSong([], () => 0)).toBeNull();
    expect(pickPlayCatalogSong([first, second], () => 0.49)).toBe(first);
    expect(pickPlayCatalogSong([first, second], () => 0.5)).toBe(second);
    const target = first.slots[0].item;
    expect(isCurrentPlaySetItem(first.chart, target)).toBe(true);
    expect(isCurrentPlaySetItem({ ...first.chart, versionId: "12345678-1234-4123-8123-123456789abd" }, target)).toBe(false);
    expect(isCurrentPlaySetItem(first.chart, { ...target, difficulty: 5 })).toBe(false);
    expect(isCurrentPlaySetItem(second.chart, target)).toBe(false);
  });
});
