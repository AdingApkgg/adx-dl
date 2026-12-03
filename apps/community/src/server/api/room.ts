import { Hono, type Context } from "hono";
import { HTTPException } from "hono/http-exception";
import { validator } from "hono/validator";
import { z } from "zod";
import { ROOM_MESSAGE_MAX } from "@/shared/room";
import type { AppEnv } from "../app-env";
import { currentAuth } from "../auth/mount";
import { prepareContentObservation } from "../location/content-profile";
import { listRoomMessages, removeRoomMessage, sendRoomMessage } from "../room/service";
import { dashAccess } from "../services/dash";

export function roomActor(c: Context<AppEnv>) {
  const auth = currentAuth(c);
  const actor = c.req.header("x-astrodx-actor");
  if (actor !== undefined && actor !== auth.user.id) throw new HTTPException(403);
  return auth.user.id;
}

const sequence = z.string().regex(/^[1-9]\d{0,9}$/u).transform(Number).pipe(z.number().int().max(2147483647));
const query = z.strictObject({ before: sequence.optional() });
const message = z.strictObject({ clientId: z.uuid().transform(value => value.toLowerCase()), text: z.string().max(ROOM_MESSAGE_MAX * 2) });
function parse<T>(schema: z.ZodType<T>, value: unknown) {
  const parsed = schema.safeParse(value);
  if (!parsed.success) throw new HTTPException(400, { message: "Invalid room request" });
  return parsed.data;
}

export const roomRoutes = new Hono<AppEnv>()
  .use(async (c, next) => { roomActor(c); await next(); })
  .get("/messages", validator("query", input => parse(query, input)), async c =>
    c.json(await listRoomMessages(c.get("services").db, roomActor(c), c.req.valid("query").before)))
  .post("/messages", validator("json", input => parse(message, input)), async c => {
    const services = c.get("services");
    const id = roomActor(c);
    const result = await sendRoomMessage(services.db, id, c.req.valid("json"), await prepareContentObservation(c, id));
    if (result.created) services.roomChanged?.();
    return c.json({ message: result.message }, result.created ? 201 : 200);
  })
  .delete("/messages/:sequence", async c => {
    const services = c.get("services");
    const actor = roomActor(c);
    const target = parse(sequence, c.req.param("sequence"));
    const staff = Boolean(await dashAccess(services, actor));
    if (await removeRoomMessage(services.db, actor, target, staff)) services.roomChanged?.();
    return c.body(null, 204);
  });
