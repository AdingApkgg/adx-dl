import { eq, or } from "drizzle-orm";
import { chatThreads } from "../db/schema";
import type { DeletionHandler } from "../services/user-deletion";

export const chatDeletionHandler: DeletionHandler = {
  name: "chat",
  hasContent: async (userId, db) => Boolean((await db.select({ id: chatThreads.id }).from(chatThreads)
    .where(or(eq(chatThreads.userLowId, userId), eq(chatThreads.userHighId, userId))).limit(1)).length),
  purge: async (userId, _options, tx) => {
    // Thread deletion cascades to messages and report evidence for either participant.
    await tx.delete(chatThreads).where(or(eq(chatThreads.userLowId, userId), eq(chatThreads.userHighId, userId)));
  },
};
