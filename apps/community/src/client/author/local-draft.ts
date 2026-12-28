import { chartPlainText, normalizeChartAliases, normalizeChartTags } from "../../shared/chart-metadata";
import type { ChartDto } from "../../shared/charts";
import type { StudioDocument } from "./studio-document";

export type DraftFields = ReturnType<typeof emptyDraftFields>;
type DraftTarget = { chartId: string; expectedRevision: number };
export type LocalChartDraft = {
  id: string;
  revision: number;
  updatedAt: number;
  fields: DraftFields;
  file: File | null;
  // While editing, file is the previous package, retained only for cancelling.
  studio?: StudioDocument;
  inferred?: Pick<DraftFields, "title" | "artist">;
  target: DraftTarget | null;
  submitted: boolean;
};

export function emptyDraftFields() {
  return { title: "", artist: "", description: "", credits: "", aliases: "", tags: "", releaseNote: "" };
}

export function newLocalDraft(chart?: ChartDto): LocalChartDraft {
  const source = chart?.publication ?? chart;
  return {
    id: crypto.randomUUID(), revision: 0, updatedAt: 0, file: null, submitted: false,
    target: chart ? { chartId: chart.id, expectedRevision: chart.revision } : null,
    fields: source ? {
      title: source.title, artist: source.artist, description: source.description, credits: source.credits,
      aliases: (source.aliases ?? []).join("\n"), tags: source.tags.map(tag => tag.label).join("\n"), releaseNote: "",
    } : emptyDraftFields(),
  };
}

export function archiveDraft(file: File, draft = newLocalDraft(), metadata?: Pick<DraftFields, "title" | "artist">): LocalChartDraft {
  if (!/\.(adx|zip)$/i.test(file.name)) throw Error("CHART_ARCHIVE_UNSUPPORTED");
  if (!file.size) throw Error("CHART_PACKAGE_INVALID");
  if (file.size > 64 * 1024 * 1024) throw Error("FILE_TOO_LARGE");
  const inferred = {
    title: metadata?.title ?? [...file.name.replace(/\.(adx|zip)$/i, "").trim()].slice(0, 120).join(""),
    artist: metadata?.artist ?? "",
  };
  // Only replace metadata that is still owned by the file picker. A creator
  // can deliberately publish under a different title than the one in the TXT.
  const fields = { ...draft.fields };
  for (const key of ["title", "artist"] as const) {
    if (!fields[key].trim() || fields[key] === draft.inferred?.[key]) fields[key] = inferred[key];
  }
  return { ...draft, file, studio: undefined, fields, inferred };
}

export function draftPublishInput(draft: LocalChartDraft) {
  if (draft.studio) throw Error("CHART_PACKAGE_INVALID");
  const fields = draft.fields;
  try {
    const title = chartPlainText(fields.title.trim(), 120);
    if (!title) throw new RangeError();
    return {
      ...draft.target, draftId: draft.id, title, artist: chartPlainText(fields.artist.trim(), 120),
      description: chartPlainText(fields.description, 2000), credits: chartPlainText(fields.credits, 1000),
      tags: normalizeChartTags(fields.tags.split("\n").filter(value => value.trim())).map(tag => tag.label),
      aliases: normalizeChartAliases(fields.aliases.split("\n").filter(value => value.trim())),
      releaseNote: chartPlainText(fields.releaseNote, 1000),
    };
  } catch {
    throw Error("CHART_METADATA_INVALID");
  }
}
