import { expect, test } from "bun:test";
import { QueryClientProvider } from "@tanstack/react-query";
import { renderToStaticMarkup } from "react-dom/server.edge";
import { MemoryRouter } from "react-router";
import { m } from "@/paraglide/messages.js";
import type { DiscussionMessage } from "@/shared/discussions";
import { makeQueryClient } from "@/shared/query-client";
import { paraglideMiddleware } from "@/paraglide/server.js";
import { DiscussionMessageCard, safeDiscussionHref } from "./discussion-ui";

test("notification links localize both private ticket routes while rejecting untrusted destinations", async () => {
  for (const prefix of ["", "/en", "/ja"]) {
    await paraglideMiddleware(new Request(`https://community.test${prefix}/me/notifications`), async () => {
      expect(safeDiscussionHref("/me/library?view=reports")).toBe(`${prefix}/me/library?view=reports`);
      expect(safeDiscussionHref("/me/reports")).toBe(`${prefix}/me/reports`);
      expect(safeDiscussionHref("/me/discussions?kind=reports")).toBe(`${prefix}/me/discussions?kind=reports`);
      expect(safeDiscussionHref("/forum/1#message-abc")).toBe(`${prefix}/forum/1#message-abc`);
      expect(safeDiscussionHref("/u/1")).toBe(`${prefix}/u/1`);
      for (const href of ["https://evil.test", "//evil.test", "/dash", "/me/reports?next=https://evil.test", "/u/1#message-abc", "/u/1?next=https://evil.test", null]) expect(safeDiscussionHref(href)).toBeNull();
      return new Response();
    });
  }
});


test("chart comments and forum replies display only visible send-time information", () => {
  const message: DiscussionMessage = {
    id: "fixture-1", rootId: null, replyToId: null, body: "Fixture reply", format: "plain",
    author: null, createdAt: "2026-12-04T09:10:15.000Z", editedAt: null, revision: 1, state: "visible",
    difficulty: null, timestampMs: null, locatable: false, publisher: false, quote: null,
    profileObservation: { countryCode: null, region: null, city: null, os: "Linux", browser: null, observedAt: "2026-12-04T09:10:13.000Z" },
  };
  const client = makeQueryClient();
  client.setQueryData(["me"], null);
  function renderMessage(state: DiscussionMessage["state"], targetType: "chart_comment" | "forum_reply") {
    return renderToStaticMarkup(
      <QueryClientProvider client={client}>
        <MemoryRouter>
          <DiscussionMessageCard message={{ ...message, state }} targetType={targetType} onChanged={() => {}} />
        </MemoryRouter>
      </QueryClientProvider>
    );
  }

  for (const targetType of ["chart_comment", "forum_reply"] as const) {
    const visible = renderMessage("visible", targetType);
    expect(visible).toContain(m.user_page_live_os({ name: "Linux" }));
    expect(visible).toContain(message.createdAt);
    expect(visible).not.toContain(message.profileObservation!.observedAt);
    expect(renderMessage("unavailable", targetType)).not.toContain("Linux");
  }
});
