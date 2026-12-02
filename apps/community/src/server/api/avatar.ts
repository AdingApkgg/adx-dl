import { Hono } from "hono";
import { z } from "zod";
import type { AppEnv } from "../app-env";
import { currentAuth } from "../auth/mount";
import { runStorageWork } from "../storage/runtime";
import { setAvatar } from "../storage/avatars";
import { readCompactAvatarInput, saveCompactAvatar, withCompactAvatarUpload } from "../storage/avatar-cas";
import { UUID_PATTERN } from "../storage/uploads";
import { StorageError, StorageUnavailableError } from "../storage/errors";
const save = z
  .object({
    fileId: z.uuid(),
    expectedRevision: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER),
  })
  .strict();
const remove = save.omit({ fileId: true });
export const avatarRoutes = new Hono<AppEnv>()
  .post("/upload", async (c) => {
    const ctx = c.get("services").storage;
    const userId = currentAuth(c).user.id;
    if (!ctx) throw new StorageUnavailableError();
    if (!ctx.publicCas) throw new StorageError(409, "PURPOSE_NOT_AVAILABLE");
    const key = c.req.header("idempotency-key") ?? "";
    const revision = c.req.header("x-avatar-revision") ?? "";
    if (!UUID_PATTERN.test(key) || !/^(0|[1-9][0-9]*)$/.test(revision) || !Number.isSafeInteger(Number(revision)))
      throw new StorageError(400, "INVALID_UPLOAD");
    const signal = AbortSignal.any([c.req.raw.signal, AbortSignal.timeout(60_000)]);
    const result = await runStorageWork(ctx, () => withCompactAvatarUpload(async () => {
      try {
        return await saveCompactAvatar(ctx, userId, await readCompactAvatarInput(c.req.raw, signal),
          Number(revision), key, signal);
      } catch (error) {
        if (signal.aborted) throw new StorageUnavailableError();
        throw error;
      }
    }));
    return c.json(result);
  })
  .put("/", async (c) => {
    const ctx = c.get("services").storage;
    const userId = currentAuth(c).user.id;
    if (!ctx) throw new StorageUnavailableError();
    if (ctx.publicCas) throw new StorageError(409, "PURPOSE_NOT_AVAILABLE");
    const parsed = save.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) throw new StorageError(400, "INVALID_UPLOAD");
    return c.json(await setAvatar(ctx, userId, parsed.data, c.req.header("idempotency-key") ?? ""));
  })
  .delete("/", async (c) => {
    const ctx = c.get("services").storage;
    const userId = currentAuth(c).user.id;
    if (!ctx) throw new StorageUnavailableError();
    const parsed = remove.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) throw new StorageError(400, "INVALID_UPLOAD");
    return c.json(
      await setAvatar(
        ctx,
        userId,
        { fileId: null, ...parsed.data },
        c.req.header("idempotency-key") ?? "",
      ),
    );
  });
