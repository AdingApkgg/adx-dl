import { infiniteQueryOptions } from "@tanstack/react-query";
import { expectOk, okJson, type ApiClient } from "@/shared/api-client";
import type { RoomMessage, RoomMessagesPage } from "@/shared/room";

type RequestOptions = { headers: Record<string, string>; init: RequestInit };
type RoomMessagesRpc = {
  $get: (args: { query?: { before: string } }, options: RequestOptions) => Promise<Response>;
  $post: (args: { json: { clientId: string; text: string } }, options: RequestOptions) => Promise<Response>;
  ":sequence": { $delete: (args: { param: { sequence: string } }, options: RequestOptions) => Promise<Response> };
};

export function roomApi(api: ApiClient, accountId: string) {
  const { room } = api.api.v1 as unknown as { room: { messages: RoomMessagesRpc } };
  const request = (signal?: AbortSignal) => ({
    headers: { "content-type": "application/json", "X-AstroDX-Actor": accountId },
    init: { cache: "no-store" as const, signal },
  });

  return {
    messages: async (before: number | null, signal?: AbortSignal): Promise<RoomMessagesPage> =>
      okJson(await room.messages.$get(before === null ? {} : { query: { before: String(before) } }, request(signal))),
    send: async (clientId: string, text: string): Promise<{ message: RoomMessage }> =>
      okJson(await room.messages.$post({ json: { clientId, text } }, request())),
    remove: async (sequence: number) => expectOk(await room.messages[":sequence"].$delete({
      param: { sequence: String(sequence) },
    }, request())),
  };
}

export const roomMessagesKey = (accountId: string) => ["room", "messages", accountId] as const;

export function roomMessagesQuery(api: ApiClient, accountId: string) {
  return infiniteQueryOptions({
    queryKey: roomMessagesKey(accountId),
    queryFn: ({ pageParam, signal }) => roomApi(api, accountId).messages(pageParam, signal),
    initialPageParam: null as number | null,
    getNextPageParam: page => page.nextBefore ?? undefined,
    gcTime: 0,
  });
}
