import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { HTTPException } from "hono/http-exception";
import { validator } from "hono/validator";
import { playSettingsBackupSchema } from "@/shared/play-settings-backup";
import type { AppEnv } from "../app-env";
import { currentAuth } from "../auth/mount";
import { readPlaySettingsBackup, savePlaySettingsBackup } from "../services/play-settings-backup";

const invalid = () => new HTTPException(400, { message: "Invalid play settings backup request" });

export const playSettingsBackupRoutes = new Hono<AppEnv>()
  .use(async (c, next) => {
    c.header("Cache-Control", "private, no-store");
    c.header("X-Content-Type-Options", "nosniff");
    c.header("X-Robots-Tag", "noindex, nofollow");
    if (c.req.header("X-AstroDX-Actor") !== currentAuth(c).user.id) {
      throw new HTTPException(403, { message: "Account changed" });
    }
    if (new URL(c.req.url).search) throw invalid();
    await next();
  })
  .get("/", async c => c.json(await readPlaySettingsBackup(c.get("services").db, currentAuth(c).user.id)))
  .put("/",
    bodyLimit({ maxSize: 2048 }),
    validator("json", value => {
      const parsed = playSettingsBackupSchema.safeParse(value);
      if (!parsed.success) throw invalid();
      return parsed.data;
    }),
    async c => c.json(await savePlaySettingsBackup(c.get("services").db, currentAuth(c).user.id, c.req.valid("json"))),
  );
