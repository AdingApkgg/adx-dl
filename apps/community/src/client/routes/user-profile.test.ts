import { QueryClientProvider } from "@tanstack/react-query";
import { describe, expect, test } from "bun:test";
import { type ComponentType, createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server.edge";
import { MemoryRouter, RouterContextProvider } from "react-router";

import { m } from "@/paraglide/messages.js";
import type { ApiClient } from "@/shared/api-client";
import { makeQueryClient } from "@/shared/query-client";
import { apiContext, queryClientContext } from "@/shared/router-context";

import UserProfile, { loader, meta } from "./user-profile";

const ID = "abc2345678";
const PUBLIC_ID = "1";
const ACTIVE = {
  id: ID,
  publicId: PUBLIC_ID,
  status: "active",
  name: "阿丁",
  image: null,
  bio: "写谱的\n也打歌",
  createdAt: "2026-09-29T08:00:00.000Z",
  hasLiveProfile: false,
};
const VIEWER = { id: "xyz2345678", name: "路人", image: null, status: "active", createdAt: ACTIVE.createdAt, deletionPurgeAt: null };

type LoaderArgs = Parameters<typeof loader>[0];
type LoaderData = Exclude<Awaited<ReturnType<typeof loader>>, Response>["data"];
type MetaArgs = Parameters<typeof meta>[0];

// 实现个人主页 loader 的资料、当前用户和公开作品接口。
function contextFor(user: object | null, viewer: object | null = null, charts = async () => Response.json({ items: [], nextCursor: null })) {
  const api = {
    api: {
      v1: {
        users: {
          ":id": {
            $get: async () =>
              user ? Response.json(user) : Response.json({ error: { code: "NOT_FOUND", message: "x" } }, { status: 404 }),
          },
        },
        me: { $get: async () => (viewer ? Response.json(viewer) : new Response(null, { status: 401 })) },
        charts: { $get: charts },
      },
    },
  } as unknown as ApiClient;
  const context = new RouterContextProvider();
  context.set(queryClientContext, makeQueryClient());
  context.set(apiContext, api);
  return context;
}

async function visit(user: object | null, viewer: object | null = null): Promise<LoaderData> {
  const result = await loader({ context: contextFor(user, viewer), params: { id: PUBLIC_ID }, request: new Request(`https://community.test/u/${PUBLIC_ID}`) } as unknown as LoaderArgs);
  if (result instanceof Response) throw result;
  return result.data;
}

function render(data: LoaderData, client = makeQueryClient()): string {
  return renderToStaticMarkup(
    createElement(
      QueryClientProvider,
      { client },
      createElement(
        MemoryRouter,
        { initialEntries: [`/u/${PUBLIC_ID}`] },
        createElement(UserProfile as unknown as ComponentType<{ loaderData: LoaderData; params: { id: string } }>, {
          loaderData: data,
          params: { id: PUBLIC_ID },
        })
      )
    )
  );
}

function textContents(html: string, selector: string): string[] {
  const contents: string[] = [];
  new HTMLRewriter().on(selector, {
    element() { contents.push(""); },
    text(chunk) { contents[contents.length - 1] += chunk.text; },
  }).transform(html);
  return contents.map(text => text.trim());
}

function metaOf(data: LoaderData) {
  const matches = [{ id: "root", loaderData: { origin: "https://community.test" } }];
  return meta({ loaderData: data, matches, location: { pathname: `/u/${PUBLIC_ID}` } } as unknown as MetaArgs);
}

describe("个人主页 loader", () => {
  test("用户不存在：抛出 404", async () => {
    const thrown = await visit(null).catch((error: unknown) => error);

    expect(thrown).toMatchObject({ init: { status: 404 } });
  });

  test("找到了：dehydrate 带着这个用户的资料和访客自己（没登录是 null）", async () => {
    const data = await visit(ACTIVE);

    const byKey = Object.fromEntries(data.dehydratedState.queries.map((query) => [query.queryKey.join("/"), query.state.data]));
    expect(byKey[`users/${PUBLIC_ID}`]).toEqual(ACTIVE);
    expect(byKey.me).toBeNull();
  });
});

describe("个人主页渲染", () => {
  test("公开观测采用本次 loader 的许可位，旧缓存和服务端首屏均不会渲染旧地区", async () => {
    const previouslyPublished = { ...ACTIVE, hasLiveProfile: true, countryRegion: "Côte d’Ivoire" };
    const shared = await visit({ ...ACTIVE, hasLiveProfile: true });
    expect(shared.hasLiveProfile).toBe(true);
    expect(render(shared)).not.toContain(m.user_page_live_location({ location: previouslyPublished.countryRegion }));

    const nowHidden = await visit(ACTIVE);
    expect(nowHidden.hasLiveProfile).toBe(false);
    const browser = makeQueryClient();
    browser.setQueryData(["users", PUBLIC_ID], previouslyPublished);
    expect(JSON.stringify(nowHidden)).not.toContain(previouslyPublished.countryRegion);
    expect(render(nowHidden, browser)).not.toContain(previouslyPublished.countryRegion);
  });

  test("头像、昵称、用户 ID、保留换行的简介、注册日期（UTC）", async () => {
    const html = render(await visit(ACTIVE));

    expect(textContents(html, '.community-kumo-avatar[aria-hidden="true"]')).toEqual(["阿"]);
    expect(html).toMatch(/<h1\b[^>]*>阿丁<\/h1>/);
    expect(html).toContain(m.user_page_id({ id: PUBLIC_ID }));
    expect(html).toContain("white-space:pre-line");
    expect(html).toContain("写谱的\n也打歌");
    expect(html).toContain(m.user_page_joined({ date: "2026-09-29" }));
  });

  test("没写简介：显示提示", async () => {
    expect(render(await visit({ ...ACTIVE, bio: "" }))).toContain(m.user_page_no_bio());
  });

  test("主人自己看：有'编辑资料'；别人看没有", async () => {
    const owner = render(await visit(ACTIVE, { ...VIEWER, id: ID }));
    const stranger = render(await visit(ACTIVE, VIEWER));

    expect(textContents(owner, 'a[href="/settings/profile"]')).toEqual([m.user_page_edit()]);
    expect(stranger).not.toContain(m.user_page_edit());
    expect(textContents(owner, 'a[href="/me/followers"]')).toEqual([m.followers_title()]);
    expect(stranger).not.toContain('/me/followers');
  });

  test("已登录的活跃用户可以从其他活跃用户的主页发私信", async () => {
    const href = `/me/messages?contact=${PUBLIC_ID}`;
    const stranger = render(await visit(ACTIVE, VIEWER));
    expect(textContents(stranger, `a[href="${href}"]`)).toEqual([m.chat_send_private_message()]);

    expect(render(await visit(ACTIVE))).not.toContain(href);
    expect(render(await visit(ACTIVE, { ...VIEWER, id: ID }))).not.toContain(href);
    expect(render(await visit(ACTIVE, { ...VIEWER, status: "pending_deletion" }))).not.toContain(href);
    expect(render(await visit({ ...ACTIVE, status: "pending_deletion" }, VIEWER))).not.toContain(href);
  });

  // spec 第 10.5 节：正在注销的用户，主页显示"该用户正在注销"。
  test("正在注销：只显示'该用户正在注销'和用户 ID", async () => {
    const html = render(await visit({ id: ID, publicId: PUBLIC_ID, status: "pending_deletion" }));

    expect(html).toContain(m.user_page_pending_title());
    expect(html).toContain(m.user_page_id({ id: PUBLIC_ID }));
    expect(textContents(html, ".community-kumo-avatar")).toEqual([]);
  });
});

describe("个人主页 meta", () => {
  test("标题是昵称，描述是简介（换行变空格），允许收录", async () => {
    const tags = metaOf(await visit(ACTIVE));

    expect(tags).toContainEqual({ title: `阿丁 - ${m.site_name()}` });
    expect(tags).toContainEqual({ name: "description", content: "写谱的 也打歌" });
    expect(tags).toContainEqual({ property: "og:title", content: "阿丁" });
    expect(tags).not.toContainEqual({ name: "robots", content: "noindex" });
    expect(tags).toContainEqual({ tagName: "link", rel: "canonical", href: `https://community.test/u/${PUBLIC_ID}` });
  });

  test("没写简介：用默认的描述；简介太长只取前 160 个字符", async () => {
    expect(metaOf(await visit({ ...ACTIVE, bio: "" }))).toContainEqual({
      name: "description",
      content: m.user_page_description({ name: "阿丁" }),
    });
    expect(metaOf(await visit({ ...ACTIVE, bio: "长".repeat(200) }))).toContainEqual({
      name: "description",
      content: `${"长".repeat(160)}…`,
    });
  });

  test("正在注销：不收录，不出现昵称", async () => {
    const tags = metaOf(await visit({ id: ID, publicId: PUBLIC_ID, status: "pending_deletion" }));

    expect(tags).toContainEqual({ name: "robots", content: "noindex" });
    expect(tags).toContainEqual({ title: `${m.user_page_pending_title()} - ${m.site_name()}` });
  });
});

test("active public profile uses the published decorative image", async () => {
  const html = render(await visit({ ...ACTIVE, image: "/media/profile.jpg" }));
  const avatar = html.match(/<img\b[^>]*\bsrc="\/media\/profile\.jpg"[^>]*>/)?.[0];
  expect(avatar).toContain('alt=""');
  expect(avatar).toContain('aria-hidden="true"');
});

test("legacy aliases redirect to numeric ID after lookup, keeping locale/query and no-store", async () => {
  for (const path of [`/u/${ID}`, `/en/u/${ID}?tab=charts`, `/ja/U/${ID}/`]) {
    const response = await loader({ context: contextFor(ACTIVE), params: { id: ID }, request: new Request(`https://community.test${path}`) } as unknown as LoaderArgs);
    expect(response).toBeInstanceOf(Response);
    expect((response as Response).status).toBe(302);
    expect((response as Response).headers.get("location")).toBe(path.replace(/\/u\/[^/?]+\/?/i, `/u/${PUBLIC_ID}`));
    expect((response as Response).headers.get("cache-control")).toBe("private, no-store");
  }
});


test("active profile requests only its own public works and pending deletion requests none", async () => {
  const active = await visit(ACTIVE);
  expect(await active.works).toEqual({ items: [], nextCursor: null });
  expect(active.worksFilters?.author).toBe(PUBLIC_ID);
  expect(render(active)).toContain(m.user_public_charts());
  const pending = await visit({ id: ID, publicId: PUBLIC_ID, status: "pending_deletion" });
  expect(pending.works).toBeNull();
  expect(render(pending)).not.toContain(m.user_public_charts());
});


test("profile renders the author identity before their public works resolve", async () => {
  const listing = Promise.withResolvers<Response>();
  const context = contextFor(ACTIVE, null, () => listing.promise);
  const request = new Request(`https://community.test/u/${PUBLIC_ID}`);
  const result = await loader({ context, params: { id: PUBLIC_ID }, request } as unknown as LoaderArgs);
  if (result instanceof Response) throw result;
  expect(render(result.data)).toContain(ACTIVE.name);
  expect(result.data.works).toBeInstanceOf(Promise);
  listing.resolve(Response.json({ items: [], nextCursor: null }));
  expect(await result.data.works).toEqual({ items: [], nextCursor: null });
});

test("profile keeps sharing with identity and fixes author scope outside the search controls", async () => {
  const html = render(await visit(ACTIVE));
  expect(html).toContain('id="author-profile"');
  expect(html).toContain('href="#author-public-charts"');
  expect(html).toContain('href="/lists?author=1"');
  expect(html).not.toContain('name="author"');
  expect(html).toContain(m.ui_social_share_profile());
  expect(html).not.toContain(`${m.discovery_reason_publisher()} #1`);
});
