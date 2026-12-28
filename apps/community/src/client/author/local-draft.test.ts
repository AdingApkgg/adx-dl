import { describe, expect, test } from "bun:test";
import { archiveDraft, draftPublishInput, emptyDraftFields } from "./local-draft";

const file = new File(["fixture"], "my-song.ADX");

describe("local chart draft", () => {
  test("keeps the selected archive and initializes a title for batch imports", () => {
    const draft = archiveDraft(file);
    expect(draft.file).toBe(file);
    expect(draft.fields).toEqual({ ...emptyDraftFields(), title: "my-song" });
    expect(draft.revision).toBe(0);
    expect(() => archiveDraft(new File(["fixture"], "other.mp4"))).toThrow("CHART_ARCHIVE_UNSUPPORTED");
    expect(() => archiveDraft(new File([], "empty.zip"))).toThrow("CHART_PACKAGE_INVALID");
  });

  test("normalizes publication metadata without altering the stored draft", () => {
    const draft = archiveDraft(file);
    draft.fields.tags = "  SIMAI\n\nsimai";
    draft.fields.aliases = " Artist\nartist ";
    draft.target = { chartId: crypto.randomUUID(), expectedRevision: 3 };
    expect(draftPublishInput(draft)).toEqual({
      ...draft.target, draftId: draft.id, title: "my-song", artist: "", description: "", credits: "",
      tags: ["SIMAI"], aliases: ["Artist"], releaseNote: "",
    });
    expect(draft.fields.tags).toBe("  SIMAI\n\nsimai");
    expect(() => draftPublishInput({ ...draft, fields: emptyDraftFields() })).toThrow("CHART_METADATA_INVALID");
  });
});

test("replacing a score refreshes inferred fields and keeps the author's own title", () => {
  const draft = archiveDraft(file, undefined, { title: "Score A", artist: "Artist A" });
  draft.fields.title = "My own title";
  const next = archiveDraft(file, draft, { title: "Score B", artist: "Artist B" });
  expect(next.fields).toMatchObject({ title: "My own title", artist: "Artist B" });
  expect(() => draftPublishInput({ ...next, studio: { source: "unfinished", media: { audio: null, cover: null, video: null } } }))
    .toThrow("CHART_PACKAGE_INVALID");
});
