import { privateChatFact, type PrivateChatFact } from "../../shared/private-chat-journal";
import { storageTombstones } from "../db/schema";
import type { DbTransaction } from "../storage/contracts";

export { awaitChartJournal as awaitChatPrivacy } from "../charts/publication-journal";

/** The caller holds the shared maintenance lock and serializes mutations for the pair. */
export async function recordChatPrivacy(tx: DbTransaction, input: PrivateChatFact): Promise<number> {
  const payload = privateChatFact.parse(input);
  const [record] = await tx.insert(storageTombstones)
    .values({ kind: "private_chat_control", payload })
    .returning({ sequence: storageTombstones.sequence });
  if (!record) throw new Error("PRIVATE_CHAT_FACT_MISSING");
  return record.sequence;
}
