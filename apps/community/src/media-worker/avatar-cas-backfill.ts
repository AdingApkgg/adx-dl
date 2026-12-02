import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { join } from "node:path";
import { and, eq, inArray, isNull } from "drizzle-orm";
import type { AvatarDto } from "@/shared/storage";
import { blobBlocks, blobDerivatives, blobs, derivedObjects, files, mediaPublications, user, userAvatars } from "../server/db/schema";
import { storeCompactAvatarPair, withCompactAvatarUpload } from "../server/storage/avatar-cas";
import { setAvatar } from "../server/storage/avatars";
import type { StorageContext } from "../server/storage/contracts";
import { StorageUnavailableError } from "../server/storage/errors";
import { checkStorageDisk } from "../server/storage/usage";
import { assertStorageNamespace } from "../worker/storage-delete";
import { copyVerified } from "./avatar";

/** An operator can retry the same account. Avatar changes between read and commit are rejected. */
export async function backfillLegacyAvatar(
  ctx: StorageContext,
  userId: string,
  signal: AbortSignal,
): Promise<AvatarDto | null> {
  if (!ctx.publicCas) throw new StorageUnavailableError();
  return withCompactAvatarUpload(async () => {
    const [row] = await ctx.db.select({
      avatar: userAvatars, file: files, blob: blobs, recipe: blobDerivatives, output: derivedObjects,
    }).from(userAvatars)
      .innerJoin(user, eq(userAvatars.userId, user.id))
      .innerJoin(files, eq(userAvatars.fileId, files.id))
      .innerJoin(blobs, eq(files.blobId, blobs.id))
      .innerJoin(blobDerivatives, and(eq(blobDerivatives.id, userAvatars.derivativeId), eq(blobDerivatives.sourceBlobId, blobs.id)))
      .innerJoin(derivedObjects, eq(derivedObjects.id, blobDerivatives.derivedObjectId))
      .innerJoin(mediaPublications, eq(mediaPublications.outputSha256, derivedObjects.outputSha256))
      .where(and(eq(userAvatars.userId, userId), eq(user.status, "active"), isNull(userAvatars.suspendedAt),
        eq(files.ownerId, userId), eq(files.state, "ready"), eq(files.purpose, "avatar"),
        eq(blobs.state, "ready"), eq(blobDerivatives.recipe, "avatar-v1"), eq(blobDerivatives.state, "ready"),
        eq(derivedObjects.state, "ready"), eq(derivedObjects.mime, "image/jpeg"), eq(mediaPublications.state, "public")));
    if (!row) return null;
    const sourceSha256 = row.blob.sha256;
    const legacySha256 = row.output.outputSha256;
    if ((await ctx.db.select().from(blobBlocks).where(inArray(blobBlocks.sha256, [sourceSha256, legacySha256]))).length)
      return null;
    await assertStorageNamespace(ctx.db, ctx, row.output.policyId, "derived");
    await checkStorageDisk(ctx);
    const dir = await mkdtemp(join(ctx.config.tempDir, "avatar-cas-backfill-"));
    try {
      const input = join(dir, "input.jpg");
      await copyVerified(ctx, "derived", row.output.key, input, row.output.size, legacySha256, signal);
      const objectId = await storeCompactAvatarPair(ctx, input, dir, signal);
      signal.throwIfAborted();
      return await setAvatar(ctx, userId, {
        fileId: null, expectedRevision: row.avatar.revision,
        compact: { objectId, sourceSha256, migration: { fileId: row.file.id, derivativeId: row.recipe.id, legacySha256 } },
      }, randomUUID());
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
}
