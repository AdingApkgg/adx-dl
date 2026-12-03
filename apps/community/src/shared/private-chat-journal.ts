import { z } from "zod";

const userId = z.string().min(1).max(128);
const pair = { version: z.literal(1), actorId: userId, otherUserId: userId };

/** The encrypted journal carries denial controls only. Private bodies live in database snapshots. */
export const privateChatFact = z.discriminatedUnion("action", [
  z.strictObject({ ...pair, action: z.literal("block") }),
  z.strictObject({ ...pair, action: z.literal("reject"), threadId: z.uuid() }),
]).refine(fact => fact.actorId !== fact.otherUserId);

export type PrivateChatFact = z.infer<typeof privateChatFact>;
