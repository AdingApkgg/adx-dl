import { z } from "zod";
import { CHAT_REQUEST_POLICIES } from "./chat";

const userId = z.string().min(1).max(128);
const pair = { version: z.literal(1), actorId: userId, otherUserId: userId };

/** The encrypted journal carries privacy controls only. Private bodies live in database snapshots. */
export const privateChatFact = z.discriminatedUnion("action", [
  z.strictObject({ ...pair, action: z.literal("block") }),
  z.strictObject({ ...pair, action: z.literal("unblock") }),
  z.strictObject({ version: z.literal(1), action: z.literal("request_policy"), actorId: userId, policy: z.enum(CHAT_REQUEST_POLICIES) }),
  z.strictObject({ ...pair, action: z.literal("reject"), threadId: z.uuid() }),
]).refine(fact => fact.action === "request_policy" || fact.actorId !== fact.otherUserId);

export type PrivateChatFact = z.infer<typeof privateChatFact>;
