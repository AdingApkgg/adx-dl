import { and, eq, isNull, notExists, or, sql } from "drizzle-orm";
import { avatarCas, avatarCasObjects } from "../db/schema/avatar-cas";
import { blobBlocks, user, userAvatars } from "../db/schema";
import type { ReferenceDb } from "./references";

export function compactAvatarAllowed(db: ReferenceDb) {
  const blocked = db.select({ hash: blobBlocks.sha256 }).from(blobBlocks).where(or(
    eq(blobBlocks.sha256, avatarCas.sourceSha256),
    eq(blobBlocks.sha256, avatarCasObjects.webpSha256),
    eq(blobBlocks.sha256, avatarCasObjects.avifSha256),
    sql`${blobBlocks.sha256} = ${avatarCas.legacySha256}`,
  ));
  return and(eq(user.status, "active"), isNull(userAvatars.fileId),
    isNull(userAvatars.suspendedAt), notExists(blocked));
}

export async function publishedCompactAvatar(
  db: ReferenceDb,
  selector: { id: string } | { legacySha256: string },
) {
  const [row] = await db.select({ object: avatarCasObjects }).from(avatarCasObjects)
    .innerJoin(avatarCas, eq(avatarCas.objectId, avatarCasObjects.id))
    .innerJoin(userAvatars, eq(userAvatars.userId, avatarCas.userId))
    .innerJoin(user, eq(user.id, avatarCas.userId))
    .where(and(
      "id" in selector ? eq(avatarCasObjects.id, selector.id) : eq(avatarCas.legacySha256, selector.legacySha256),
      compactAvatarAllowed(db),
    ))
    .orderBy(avatarCasObjects.id)
    .limit(1);
  return row?.object ?? null;
}
