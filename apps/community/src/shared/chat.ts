export const CHAT_REQUEST_MAX = 300;
export const CHAT_MESSAGE_MAX = 2000;
export const CHAT_REPORT_REASON_MAX = 500;
export const CHAT_LIVE_PATH = "/api/v1/me/chat/live";
export const CHAT_HEARTBEAT_MS = 25_000;

export type ChatThread = {
  id: string;
  status: "pending" | "accepted" | "closed";
  initiatedByMe: boolean;
  peer: { publicId: string; name: string };
  chartPublicId: string | null;
  updatedAt: string;
  unread: boolean;
  requestText: string | null;
  lastSequence: number;
};

export type ChatMessage = {
  sequence: number;
  authoredByMe: boolean;
  text: string;
  createdAt: string;
  clientId: string | null;
};
