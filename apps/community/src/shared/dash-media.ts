export const dashMediaKinds = ["chart-file", "preview", "avatar"] as const;
export type DashMediaKind = (typeof dashMediaKinds)[number];
export const dashMediaSorts = ["recent", "references", "size"] as const;
export const dashMediaNoteFilters = ["present", "absent"] as const;
export type DashMediaFilter = {
  q?: string;
  kind?: DashMediaKind;
  sort?: (typeof dashMediaSorts)[number];
  notes?: (typeof dashMediaNoteFilters)[number];
};
export const DASH_MEDIA_NOTE_LIMIT = 1000;

export type DashMediaItem = {
  kinds: DashMediaKind[];
  name: string;
  key: string;
  sha256: string;
  mime: string | null;
  size: number;
  bucket: string;
  createdAt: string;
  url: string;
  referenceCount: number;
  note: string;
};

export type DashMediaPage = { items: DashMediaItem[]; hasNext: boolean };

export type DashMediaReference = {
  kind: "chart" | "user";
  name: string;
  publicId: string | null;
  uses: { kind: DashMediaKind; label: string }[];
};

export type DashMediaDetail = {
  key: string;
  name: string;
  note: string;
  referenceCount: number;
  references: DashMediaReference[];
  hasNext: boolean;
};
