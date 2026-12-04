import { infiniteQueryOptions } from "@tanstack/react-query";
import { expectOk, okJson, type ApiClient } from "@/shared/api-client";
import type { RoomEmoji, RoomIdentity, RoomMessage, RoomMessageInput, RoomMessagesPage } from "@/shared/room";

type RequestOptions = { headers: Record<string, string>; init: RequestInit };
export type RoomView = { q?: string; around?: number };

export function roomApi(api: ApiClient, accountId: string) {
  const { messages, people } = api.api.v1.room;
  const request = (signal?: AbortSignal): RequestOptions => ({
    headers: { "content-type": "application/json", "X-AstroDX-Actor": accountId },
    init: { cache: "no-store", signal },
  });
  const params = (sequence: number) => ({ sequence: String(sequence) });
  return {
    messages: async (before: number | null, signal?: AbortSignal, view: RoomView = {}): Promise<RoomMessagesPage> =>
      okJson(await messages.$get({ query: {
        ...(before === null ? (view.around ? { around: String(view.around) } : {}) : { before: String(before) }),
        ...(view.q ? { q: view.q } : {}),
      } }, request(signal))),
    people: async (q: string, signal?: AbortSignal): Promise<{ people: RoomIdentity[] }> =>
      okJson(await people.$get({ query: { q } }, request(signal))),
    send: async (input: RoomMessageInput): Promise<{ message: RoomMessage }> =>
      okJson(await messages.$post({ json: input }, request())),
    edit: async (sequence: number, revision: number, text: string) =>
      expectOk(await messages[":sequence"].$patch({ param: params(sequence), json: { revision, text } }, request())),
    react: async (sequence: number, emoji: RoomEmoji, active: boolean) =>
      expectOk(await messages[":sequence"].reaction.$put({ param: params(sequence), json: { emoji, active } }, request())),
    remove: async (sequence: number) => expectOk(await messages[":sequence"].$delete({ param: params(sequence) }, request())),
  };
}

export const roomMessagesKey = (accountId: string, view: RoomView = {}) => ["room", "messages", accountId, view] as const;

export function roomMessagesQuery(api: ApiClient, accountId: string, view: RoomView = {}) {
  return infiniteQueryOptions({
    queryKey: roomMessagesKey(accountId, view),
    queryFn: ({ pageParam, signal }) => roomApi(api, accountId).messages(pageParam, signal, view),
    initialPageParam: null as number | null,
    getNextPageParam: page => page.nextBefore ?? undefined,
    gcTime: 0,
  });
}
