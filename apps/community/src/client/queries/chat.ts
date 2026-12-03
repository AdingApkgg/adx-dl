import { infiniteQueryOptions, queryOptions } from "@tanstack/react-query";
import { expectOk, okJson, type ApiClient } from "@/shared/api-client";
import type { ChatMessage, ChatRequestPolicy, ChatThread } from "@/shared/chat";

type Rpc = (args: { param?: { id: string }; query?: Record<string, string>; json?: object }, options: { headers: Record<string, string>; init: RequestInit }) => Promise<Response>;
type ChatNode = {
  $get: Rpc;
  recipients: { $get: Rpc };
  preferences: { $put: Rpc };
  requests: { $post: Rpc };
  threads: { ":id": {
    accept: { $post: Rpc };
    reject: { $post: Rpc };
    messages: { $get: Rpc; $post: Rpc };
    read: { $put: Rpc };
    block: { $post: Rpc };
    report: { $post: Rpc };
  } };
};

export type ChatInbox = { enabled: boolean; requestPolicy?: ChatRequestPolicy; threads: ChatThread[] };
type MessagePage = { messages: ChatMessage[]; hasMore: boolean };

function request(accountId: string, signal?: AbortSignal) {
  return {
    headers: { "content-type": "application/json", "X-AstroDX-Actor": accountId },
    init: { cache: "no-store" as const, signal },
  };
}

export function chatApi(api: ApiClient, accountId: string) {
  const chat = (api.api.v1.me as unknown as { chat: ChatNode }).chat;
  const thread = chat.threads[":id"];
  const param = (id: string) => ({ id: encodeURIComponent(id) });

  return {
    inbox: async (signal?: AbortSignal): Promise<ChatInbox> => okJson(await chat.$get({}, request(accountId, signal))),
    recipients: async (q: string, signal: AbortSignal): Promise<{ recipients: ChatThread["peer"][] }> =>
      okJson(await chat.recipients.$get({ query: { q } }, request(accountId, signal))),
    preferences: async (requestPolicy: ChatRequestPolicy) => expectOk(await chat.preferences.$put({ json: { requestPolicy } }, request(accountId))),
    request: async (recipientPublicId: string, chartPublicId: string | null, text: string): Promise<{ thread: ChatThread }> =>
      okJson(await chat.requests.$post({ json: { recipientPublicId, ...(chartPublicId ? { chartPublicId } : {}), text } }, request(accountId))),
    accept: async (id: string) => expectOk(await thread.accept.$post({ param: param(id), json: {} }, request(accountId))),
    reject: async (id: string) => expectOk(await thread.reject.$post({ param: param(id), json: {} }, request(accountId))),
    messages: async (id: string, before: number | null, signal: AbortSignal): Promise<MessagePage> =>
      okJson(await thread.messages.$get({ param: param(id), ...(before === null ? {} : { query: { before: String(before) } }) }, request(accountId, signal))),
    send: async (id: string, clientId: string, text: string): Promise<{ message: ChatMessage }> =>
      okJson(await thread.messages.$post({ param: param(id), json: { clientId, text } }, request(accountId))),
    read: async (id: string, sequence: number, signal: AbortSignal) =>
      expectOk(await thread.read.$put({ param: param(id), json: { sequence } }, request(accountId, signal))),
    block: async (id: string) => expectOk(await thread.block.$post({ param: param(id), json: {} }, request(accountId))),
    report: async (id: string, messageSequence: number, reason: string) =>
      expectOk(await thread.report.$post({ param: param(id), json: { messageSequence, reason } }, request(accountId))),
  };
}

export const chatKey = (accountId: string) => ["me", "chat", accountId] as const;
const inboxKey = (accountId: string) => [...chatKey(accountId), "inbox"] as const;

export function inboxQuery(api: ApiClient, accountId: string) {
  return queryOptions({
    queryKey: inboxKey(accountId),
    queryFn: ({ signal }) => chatApi(api, accountId).inbox(signal),
    gcTime: 0,
  });
}

export function threadMessagesQuery(api: ApiClient, accountId: string, threadId: string, enabled: boolean) {
  return infiniteQueryOptions({
    queryKey: [...chatKey(accountId), "messages", threadId],
    queryFn: ({ pageParam, signal }) => chatApi(api, accountId).messages(threadId, pageParam, signal),
    initialPageParam: null as number | null,
    getNextPageParam: page => page.hasMore ? page.messages[0]?.sequence : undefined,
    enabled,
    gcTime: 0,
  });
}

type ReportSummary = {
  id: string;
  reporterPublicId: string | null;
  reportedPublicId: string | null;
  createdAt: string;
  status: "pending" | "resolved";
};
type ReportDetail = ReportSummary & {
  reason: string;
  evidenceText: string | null;
  messageCreatedAt: string;
  resolvedAt: string | null;
  resolution: "dismissed" | "handled" | null;
};
type ReportNode = { $get: Rpc; ":id": { $get: Rpc; $put: Rpc } };

export function adminChatApi(api: ApiClient, accountId: string) {
  const reports = (api.api.v1.dash as unknown as { chat: { reports: ReportNode } }).chat.reports;
  const report = reports[":id"];
  return {
    reports: async (status: ReportSummary["status"], signal?: AbortSignal): Promise<{ reports: ReportSummary[] }> =>
      okJson(await reports.$get({ query: { status } }, request(accountId, signal))),
    evidence: async (id: string, signal: AbortSignal): Promise<{ report: ReportDetail }> =>
      okJson(await report.$get({ param: { id: encodeURIComponent(id) } }, request(accountId, signal))),
    resolve: async (id: string, resolution: "dismissed" | "handled") =>
      expectOk(await report.$put({ param: { id: encodeURIComponent(id) }, json: { resolution } }, request(accountId))),
  };
}
