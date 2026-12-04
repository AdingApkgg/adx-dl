import { Hono, type Context } from "hono";
import { HTTPException } from "hono/http-exception";
import { validator } from "hono/validator";
import { z } from "zod";
import { ROOM_MENTION_MAX, ROOM_MESSAGE_MAX, ROOM_REACTIONS, ROOM_SEQUENCE_MAX } from "@/shared/room";
import type { AppEnv } from "../app-env";
import { currentAuth } from "../auth/mount";
import { prepareContentObservation } from "../location/content-profile";
import { editRoomMessage, findRoomPeople, listRoomMessages, removeRoomMessage, sendRoomMessage, setRoomReaction } from "../room/service";
import { dashAccess } from "../services/dash";

export function roomActor(c: Context<AppEnv>) {
  const auth = currentAuth(c);
  const actor = c.req.header("x-astrodx-actor");
  if (actor !== undefined && actor !== auth.user.id) throw new HTTPException(403);
  return auth.user.id;
}

const positiveSequence = z.number().int().min(1).max(ROOM_SEQUENCE_MAX);
const sequence = z.string().regex(/^[1-9]\d{0,9}$/u).transform(Number).pipe(positiveSequence);
const search = z.string().trim().min(1).max(80);
const query = z.strictObject({ before: sequence.optional(), around: sequence.optional(), q: search.optional() })
  .refine(value => value.around === undefined || (value.before === undefined && value.q === undefined));
const text = z.string().max(ROOM_MESSAGE_MAX * 2);
const message = z.strictObject({
  clientId: z.uuid().transform(value => value.toLowerCase()), text, replyTo: positiveSequence.optional(),
  mentions: z.array(z.string().regex(/^[1-9]\d{0,18}$/u)).max(ROOM_MENTION_MAX).optional(),
});
const edit = z.strictObject({ revision: positiveSequence, text });
const reaction = z.strictObject({ emoji: z.enum(ROOM_REACTIONS), active: z.boolean() });
function parse<T>(schema: z.ZodType<T>, value: unknown) {
  const parsed = schema.safeParse(value);
  if (!parsed.success) throw new HTTPException(400, { message: "Invalid room request" });
  return parsed.data;
}

export const roomRoutes = new Hono<AppEnv>()
  .use(async (c, next) => { roomActor(c); await next(); })
  .get("/messages", validator("query", input => parse(query, input)), async c =>
    c.json(await listRoomMessages(c.get("services").db, roomActor(c), c.req.valid("query"))))
  .get("/people", validator("query", input => parse(z.strictObject({ q: search }), input)), async c =>
    c.json({ people: await findRoomPeople(c.get("services").db, roomActor(c), c.req.valid("query").q) }))
  .post("/messages", validator("json", input => parse(message, input)), async c => {
    const services = c.get("services");
    const id = roomActor(c);
    const result = await sendRoomMessage(services.db, id, c.req.valid("json"), await prepareContentObservation(c, id));
    if (result.created) services.roomChanged?.();
    return c.json({ message: result.message }, result.created ? 201 : 200);
  })
  .patch("/messages/:sequence", validator("json", input => parse(edit, input)), async c => {
    const services = c.get("services");
    if (await editRoomMessage(services.db, roomActor(c), parse(sequence, c.req.param("sequence")), c.req.valid("json"))) services.roomChanged?.();
    return c.body(null, 204);
  })
  .put("/messages/:sequence/reaction", validator("json", input => parse(reaction, input)), async c => {
    const services = c.get("services"), { emoji, active } = c.req.valid("json");
    if (await setRoomReaction(services.db, roomActor(c), parse(sequence, c.req.param("sequence")), emoji, active)) services.roomChanged?.();
    return c.body(null, 204);
  })
  .delete("/messages/:sequence", async c => {
    const services = c.get("services");
    const actor = roomActor(c);
    const target = parse(sequence, c.req.param("sequence"));
    const staff = Boolean(await dashAccess(services, actor));
    if (await removeRoomMessage(services.db, actor, target, staff)) services.roomChanged?.();
    return c.body(null, 204);
  });
