import type { ProfileObservation } from "./live-profile";
export const ROOM_LIVE_PATH = "/api/v1/room/live";
export const ROOM_HEARTBEAT_MS = 25_000;
export const ROOM_MESSAGE_MAX = 500;
export const ROOM_PAGE_SIZE = 50;

export type RoomMessage = {
  profileObservation?: ProfileObservation;
  sequence: number;
  sender: { publicId: string; name: string; image: string | null };
  authoredByMe: boolean;
  text: string;
  createdAt: string;
};

export type RoomMessagesPage = { messages: RoomMessage[]; nextBefore: number | null };
export type RoomLiveEvent = { type: "room.changed" | "room.heartbeat" };
