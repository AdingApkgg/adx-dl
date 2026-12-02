export const dashMediaKinds = ["chart-file", "preview", "avatar"] as const;
export type DashMediaKind = (typeof dashMediaKinds)[number];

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
};

export type DashMediaPage = { items: DashMediaItem[]; hasNext: boolean };
