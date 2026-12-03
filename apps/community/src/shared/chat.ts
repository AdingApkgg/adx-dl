import type { ProfileObservation } from "./live-profile";
export const CHAT_REQUEST_MAX = 300;
export const CHAT_RECIPIENT_QUERY_MAX = 80;
export const CHAT_MESSAGE_MAX = 2000;
export const CHAT_REPORT_REASON_MAX = 500;
export const CHAT_LIVE_PATH = "/api/v1/me/chat/live";
export const CHAT_HEARTBEAT_MS = 25_000;

export function isChatRecipientQuery(value: string): boolean {
  const length = Array.from(value).length;
  return length > 0 && length <= CHAT_RECIPIENT_QUERY_MAX && !/\p{Cc}|\p{Cs}/u.test(value);
}

export const CHAT_REQUEST_POLICIES = ["all", "mutual", "off"] as const;
export type ChatRequestPolicy = (typeof CHAT_REQUEST_POLICIES)[number];

export type ChatThread = {
  id: string;
  status: "pending" | "accepted" | "closed";
  initiatedByMe: boolean;
  peer: { publicId: string; name: string };
  chartPublicId: string | null;
  updatedAt: string;
  unread: boolean;
  requestText: string | null;
  requestObservation?: ProfileObservation;
  lastSequence: number;
};

export type ChatMessage = {
  profileObservation?: ProfileObservation;
  sequence: number;
  authoredByMe: boolean;
  text: string;
  createdAt: string;
  clientId: string | null;
};
