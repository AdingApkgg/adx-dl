import type { ProfileObservation } from "./live-profile";

export const ROOM_LIVE_PATH = "/api/v1/room/live";
export const ROOM_HEARTBEAT_MS = 25_000;
export const ROOM_MESSAGE_MAX = 500;
export const ROOM_PAGE_SIZE = 50;
export const ROOM_MENTION_MAX = 5;
export const ROOM_SEQUENCE_MAX = 2_147_483_647;
export const ROOM_REACTIONS = ["👍", "❤️", "😂", "🎉", "👀", "🙏"] as const;

export type RoomEmoji = typeof ROOM_REACTIONS[number];
export type RoomIdentity = { publicId: string; name: string; image: string | null };
export type RoomQuote = { sequence: number; sender: RoomIdentity | null; text: string | null };
export type RoomReaction = { emoji: RoomEmoji; count: number; reactedByMe: boolean };
export type RoomMessageInput = { clientId: string; text: string; replyTo?: number; mentions?: string[] };

export type RoomMessage = {
  profileObservation?: ProfileObservation;
  sequence: number;
  sender: RoomIdentity;
  authoredByMe: boolean;
  text: string;
  format?: "plain" | "markdown";
  createdAt: string;
  editedAt?: string | null;
  revision?: number;
  replyTo?: RoomQuote | null;
  mentions?: RoomIdentity[];
  reactions?: RoomReaction[];
};

export type RoomMessagesPage = { messages: RoomMessage[]; nextBefore: number | null };
export type RoomLiveEvent = { type: "room.changed" | "room.heartbeat" };
