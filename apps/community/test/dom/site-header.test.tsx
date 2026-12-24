import { QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { afterEach, describe, expect, test, vi } from "vitest";

import { m } from "@/paraglide/messages.js";
import { AppProviders } from "@/client/components/app-providers";
import { MobileNavigation, SiteHeader } from "@/client/components/site-header";
import { makeQueryClient } from "@/shared/query-client";

// 退出登录走 Better Auth 的客户端；它在创建时就记下了 fetch，换不掉，所以直接换掉它的 signOut。
const signOut = vi.hoisted(() => vi.fn());
vi.mock("@/client/lib/auth-client", () => ({ authClient: { signOut } }));

const USER = { id: "abc2345678", name: "阿丁", image: null as string | null, status: "active", createdAt: "", deletionPurgeAt: null };

// 页头装在真的 Provider 里；path 同时是浏览器地址（Paraglide 按它判断语言）和路由的当前地址。
function renderHeader(path: string, me: typeof USER | null) {
  window.history.replaceState(null, "", path);
  const queryClient = makeQueryClient();
  queryClient.setQueryData(["me"], me);
  queryClient.setQueryData(["me","notifications","count",me?.id],0);
  render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={[path]}>
        <AppProviders>
          <SiteHeader />
          <MobileNavigation />
        </AppProviders>
      </MemoryRouter>
    </QueryClientProvider>
  );
  return userEvent.setup();
}

// 菜单里每一项：名字和链接地址（"退出登录"是按钮，没有地址）。
function menuItems() {
  return within(screen.getByRole("menu"))
    .getAllByRole("menuitem")
    .map((item) => ({ name: item.textContent, href: item.getAttribute("href") }));
}

afterEach(() => {
  vi.restoreAllMocks();
  signOut.mockReset();
});

test.each([
  ["/", "iNote 自制谱社区"],
  ["/en", "iNote Community"],
  ["/ja", "iNote コミュニティ"],
])("页头 %s 的品牌和首页链接使用 iNote", (path, label) => {
  renderHeader(path, null);
  const home = within(screen.getByRole("banner")).getByRole("link", { name: label });
  expect(within(home).getByText("iNote", { exact: true })).toBeTruthy();
});

describe("页头的账号菜单", () => {
  test("登录了：点头像打开菜单，有私信、我的主页、站内工具、账号设置和退出登录", async () => {
    const user = renderHeader("/", USER);
    await user.click(screen.getByRole("button", { name: m.nav_account_menu({ name: USER.name }) }));

    expect(menuItems()).toEqual([
      {name:m.library_title(),href:"/me/library"},
      {name:m.author_workbench(),href:"/me/workbench"},
      {name:m.following_feed_title(),href:"/me/feed"},
      {name:m.followers_title(),href:"/me/followers"},
      {name:m.chat_title(),href:"/me/messages"},
      {name:m.nav_my_page(),href:`/u/${USER.id}`},
      {name:m.nav_profile(),href:"/settings/profile"},
      {name:m.nav_account(),href:"/settings/account"},
      {name:m.nav_sign_out(),href:null},
    ]);
  });

  test("英文页面上，菜单里的链接带 /en 前缀", async () => {
    const user = renderHeader("/en/settings/profile", USER);
    await user.click(screen.getByRole("button", { name: m.nav_account_menu({ name: USER.name }, { locale: "en" }) }));

    expect(menuItems().map((item) => item.href)).toEqual(["/en/me/library","/en/me/workbench","/en/me/feed","/en/me/followers","/en/me/messages", `/en/u/${USER.id}`, "/en/settings/profile", "/en/settings/account", null]);
  });

  test("待注销的用户（在注销提示页上）：菜单里只有退出登录", async () => {
    const user = renderHeader("/account-deletion", { ...USER, status: "pending_deletion" });
    await user.click(screen.getByRole("button", { name: m.nav_account_menu({ name: USER.name }) }));

    expect(menuItems()).toEqual([{ name: m.nav_sign_out(), href: null }]);
  });

  test("退出登录成功：整页回到当前语言的首页", async () => {
    localStorage.setItem(`astrodx-uploads:${USER.id}`, "[]");
    localStorage.setItem("astrodx-uploads:another", "[]");
    signOut.mockResolvedValue({ data: { success: true }, error: null });
    const assign = vi.spyOn(window.location, "assign").mockImplementation(() => {});
    const user = renderHeader("/en/settings/profile", USER);
    await user.click(screen.getByRole("button", { name: m.nav_account_menu({ name: USER.name }, { locale: "en" }) }));
    await user.click(screen.getByRole("menuitem", { name: m.nav_sign_out({}, { locale: "en" }) }));

    expect(signOut).toHaveBeenCalledTimes(1);
    expect(assign).toHaveBeenCalledWith("/en/");
    expect(localStorage.getItem(`astrodx-uploads:${USER.id}`)).toBeNull();
    expect(localStorage.getItem("astrodx-uploads:another")).toBe("[]");
  });

  // 会话还在：不能让用户以为已经退出，提示失败、留在本页。
  test("退出登录失败（服务器 500）：toast 提示出错，页面不跳走", async () => {
    localStorage.setItem(`astrodx-uploads:${USER.id}`, "[]");
    signOut.mockResolvedValue({ data: null, error: { status: 500, statusText: "Internal Server Error" } });
    const assign = vi.spyOn(window.location, "assign").mockImplementation(() => {});
    const user = renderHeader("/", USER);
    await user.click(screen.getByRole("button", { name: m.nav_account_menu({ name: USER.name }) }));
    await user.click(screen.getByRole("menuitem", { name: m.nav_sign_out() }));

    const notifications = await screen.findByRole("list", { name: m.toast_region() });
    expect(within(notifications).getByText(m.error_unknown())).toBeTruthy();
    expect(assign).not.toHaveBeenCalled();
    expect(localStorage.getItem(`astrodx-uploads:${USER.id}`)).toBe("[]");
  });

  test("没登录：'登录'链接带着当前地址", () => {
    renderHeader("/u/abc2345678?tab=2", null);

    expect(screen.getByRole("link", { name: m.nav_sign_in() }).getAttribute("href")).toBe(
      "/login?next=%2Fu%2Fabc2345678%3Ftab%3D2"
    );
  });
});

describe("页头的语言切换", () => {
  test("下拉菜单里是同一页面的三种语言，当前语言标了出来", async () => {
    const user = renderHeader("/en/u/abc2345678?tab=2", null);
    await user.click(screen.getByRole("button", { name: m.nav_language({ language: m.language_en() }, { locale: "en" }) }));

    const items = within(screen.getByRole("menu")).getAllByRole("menuitem");
    expect(items.map((item) => [item.textContent, item.getAttribute("href"), item.getAttribute("hreflang")])).toEqual([
      [m.language_zh(), "/u/abc2345678?tab=2", "zh-CN"],
      [m.language_en(), "/en/u/abc2345678?tab=2", "en"],
      [m.language_ja(), "/ja/u/abc2345678?tab=2", "ja"],
    ]);
    expect(items.map((item) => item.getAttribute("aria-current"))).toEqual([null, "true", null]);
    expect(items.map((item) => item.getAttribute("lang"))).toEqual(["zh-CN", "en", "ja"]);
    // 普通的 <a>，整页跳转（spec 第 11.1 节）：React Router 的 Link 会带 data-discover。
    expect(items.map((item) => [item.tagName, item.hasAttribute("data-discover")])).toEqual([
      ["A", false],
      ["A", false],
      ["A", false],
    ]);
  });
});

test("account menu image is decorative; broken image keeps the accessible account button", async () => {
  const user = renderHeader("/", { ...USER, image: "/media/broken.jpg" });
  const name = m.nav_account_menu({ name: USER.name });
  const button = screen.getByRole("button", { name });
  const image = button.querySelector("img")!;
  expect(image.getAttribute("aria-hidden")).toBe("true");
  expect(image.getAttribute("alt")).toBe("");

  fireEvent.error(image);
  expect(image.hidden).toBe(true);
  const initial = within(button).getByText("阿", { exact: true });
  expect(initial.closest("[hidden]")).toBeNull();
  expect(getComputedStyle(initial).display).not.toBe("none");
  expect(within(button).queryByRole("img")).toBeNull();
  expect(screen.getByRole("button", { name })).toBe(button);
  await user.click(button);
  expect(within(screen.getByRole("menu")).getByRole("menuitem", { name: m.nav_profile() })).toBeTruthy();
});

// Deferred until the consolidated release window, along with responsive browser checks.
describe("grouped site navigation",()=>{
 test("more sheet exposes secondary routes in the current locale",async()=>{
  const user=renderHeader("/en/charts",null);
  await user.click(screen.getByRole("button",{name:m.ui_more({},{locale:"en"})}));
  const sheet=screen.getByRole("dialog");
  expect(within(sheet).getByRole("link",{name:m.download_title({},{locale:"en"})}).getAttribute("href")).toBe("/en/downloads");
  expect(within(sheet).getByRole("link",{name:m.site_help({},{locale:"en"})}).getAttribute("href")).toBe("/en/help");
  expect(within(sheet).getByRole("link",{name:m.language_ja()}).getAttribute("href")).toBe("/ja/charts");
  await user.click(within(sheet).getByRole("link",{name:m.site_help({},{locale:"en"})}));
  expect(screen.queryByRole("dialog")).toBeNull();
 });
 test("detail routes retain chart context without a second search form",()=>{
  renderHeader("/charts/1",null);
  const nav=screen.getByRole("navigation",{name:m.site_navigation()});
  expect(within(nav).getByRole("link",{name:m.ui_nav_charts()}).getAttribute("aria-current")).toBe("page");
  expect(within(nav).getByRole("link",{name:m.discovery_search_label()}).getAttribute("href")).toBe("/search?focus=search");
  expect(screen.queryByRole("combobox")).toBeNull();
 });
});

describe("Kumo navigation sidebar", () => {
  test("public navigation exposes secondary pages without opening a settings dialog", () => {
    renderHeader("/en/help/upload", null);
    const nav = screen.getByRole("navigation", { name: m.ui_group_site({}, { locale: "en" }) });
    const help = within(nav).getByRole("link", { name: m.site_help({}, { locale: "en" }) });
    expect(help.getAttribute("href")).toBe("/en/help");
    expect(help.getAttribute("aria-current")).toBe("page");
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.queryByRole("navigation", { name: m.ui_group_create({}, { locale: "en" }) })).toBeNull();
  });

  test("signed-in navigation retains author and account routes with nested active state", () => {
    renderHeader("/ja/me/charts/42/edit", USER);
    const create = screen.getByRole("navigation", { name: m.ui_group_create({}, { locale: "ja" }) });
    const charts = within(create).getByRole("link", { name: `${m.charts_title({}, { locale: "ja" })} · ${m.ui_group_create({}, { locale: "ja" })}` });
    expect(charts.getAttribute("aria-current")).toBe("page");
    expect(charts.getAttribute("href")).toBe("/ja/me/charts");
    expect(screen.getByRole("navigation", { name: m.ui_group_account({}, { locale: "ja" }) })).toBeTruthy();
  });

  test("pending deletion does not expose signed-in workspace links", () => {
    renderHeader("/account-deletion", { ...USER, status: "pending_deletion" });
    expect(screen.queryByRole("navigation", { name: m.ui_group_create() })).toBeNull();
  });

  test("mobile menu uses the same personal routes and closes after selection", async () => {
    const user = renderHeader("/me/library", USER);
    await user.click(screen.getByRole("button", { name: m.ui_more() }));
    const dialog = screen.getByRole("dialog");
    expect(within(dialog).getByRole("button", { name: m.ui_navigation_close() })).toBeTruthy();
    const create = within(dialog).getByRole("navigation", { name: m.ui_group_create() });
    await user.click(within(create).getByRole("link", { name: `${m.author_workbench()} · ${m.ui_group_create()}` }));
    expect(screen.queryByRole("dialog")).toBeNull();
    const sidebar = await screen.findByRole("navigation", { name: m.ui_group_create() });
    const selected = await within(sidebar).findByRole("link", { name: `${m.author_workbench()} · ${m.ui_group_create()}` });
    expect(selected.getAttribute("aria-current")).toBe("page");
  });
});
