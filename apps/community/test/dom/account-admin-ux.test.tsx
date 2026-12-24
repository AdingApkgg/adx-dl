import { type ComponentType, type ReactNode, useLayoutEffect } from "react";
import { dehydrate, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { createMemoryRouter, MemoryRouter, RouterContextProvider, RouterProvider } from "react-router";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { SettingsNavigation } from "@/client/components/settings-navigation";
import { DashboardNavigation } from "@/client/components/dashboard-navigation";
import { DashPager, dashFilterHref } from "@/client/components/dash-ui";
import Login from "@/client/routes/login";
import SettingsAccount, { loader as accountLoader } from "@/client/routes/settings-account";
import SettingsProfile, { loader as profileLoader } from "@/client/routes/settings-profile";
import Dash from "@/client/routes/dash";
import DashLists from "@/client/routes/dash-lists";
import { m } from "@/paraglide/messages.js";
import { createApiClient } from "@/shared/api-client";
import { DEFAULT_LIVE_PROFILE_SETTINGS, type LiveLocation } from "@/shared/live-profile";
import { makeQueryClient } from "@/shared/query-client";
import { apiContext, queryClientContext } from "@/shared/router-context";

const actions = vi.hoisted(() => ({ social: vi.fn(), passkey: vi.fn(), add: vi.fn(), remove: vi.fn(), unlink: vi.fn(), signOut: vi.fn(), clearImports: vi.fn(), reset: vi.fn() }));
vi.mock("@/client/lib/auth-client", () => ({ authClient: { signIn: { social: actions.social, passkey: actions.passkey }, passkey: { addPasskey: actions.add, deletePasskey: actions.remove }, unlinkAccount: actions.unlink, signOut: actions.signOut } }));
vi.mock("@/client/lib/turnstile", () => ({ useTurnstile: () => ({ ref: { current: null }, token: "fixture-token", failed: false, reset: actions.reset }) }));
vi.mock("@/client/imports/provider", () => ({ clearDeviceImports: actions.clearImports }));
const { lookupGpsRegionCode, refreshProfileObservation } = vi.hoisted(() => ({ lookupGpsRegionCode: vi.fn(), refreshProfileObservation: vi.fn() }));
vi.mock("@/client/lib/gps-region", () => ({ lookupGpsRegionCode }));
vi.mock("@/client/lib/live-profile", () => ({ refreshProfileObservation }));
const api = createApiClient("https://community.test");
vi.mock("@/client/lib/browser", async importOriginal => ({ ...await importOriginal<typeof import("@/client/lib/browser")>(), getRenderApi: () => api, getBrowserApi: () => api }));
const USER = { id: "owner", publicId: "1", name: "Owner", image: null, status: "active", isAdmin: true, createdAt: "2026-10-24T00:00:00Z", deletionPurgeAt: null };
const PROFILE = { name: "Owner", bio: "Private profile draft", image: null, avatarRevision: 0, onboardedAt: USER.createdAt, liveProfile: DEFAULT_LIVE_PROFILE_SETTINGS };
const LOGINS = { accounts: [{ id: "google-owned", provider: "google", email: "owner@example.test", createdAt: USER.createdAt }], passkeys: [] };
const SESSIONS = { sessions: [{ id: "current", browser: "Current browser", os: "Test OS", current: true, country: null, createdAt: USER.createdAt, lastActiveAt: USER.createdAt }, { id: "other-device", browser: "Other browser", os: "Remote OS", current: false, country: null, createdAt: USER.createdAt, lastActiveAt: USER.createdAt }] };
const OPTIONS = { turnstileSiteKey: "fixture", qq: { available: false, botQq: null }, awmc: { available: true } };
type HydratedPage = ComponentType<{ loaderData: { userId: string; dehydratedState: ReturnType<typeof dehydrate> } }>;
const Account = SettingsAccount as unknown as HydratedPage, Profile = SettingsProfile as unknown as HydratedPage, LoginPage = Login as unknown as HydratedPage;
let requests: { method: string; path: string; body: unknown }[];
let ipLocation: LiveLocation;
let currentProfile: typeof PROFILE;
beforeEach(() => {
  vi.clearAllMocks();
  requests = [];
  ipLocation = { countryCode: "JP", region: "Tokyo", city: "Shinjuku" };
  currentProfile = { ...PROFILE, liveProfile: { ...PROFILE.liveProfile } };
  vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const path = new URL(input instanceof Request ? input.url : String(input)).pathname;
    const method = init?.method ?? (input instanceof Request ? input.method : "GET");
    const body = init?.body ? String(init.body) : input instanceof Request ? await input.clone().text() : "";
    const payload = body ? JSON.parse(body) : null;
    requests.push({ path, method, body: payload });
    if (method === "POST" && path === "/api/v1/me/profile/location/ip") return Response.json(ipLocation);
    if (method === "PATCH" && path === "/api/v1/me/profile") {
      currentProfile = {
        ...currentProfile, name: payload.name, bio: payload.bio,
        liveProfile: { ...currentProfile.liveProfile, ...payload.liveProfile },
      };
      return Response.json(currentProfile);
    }
    if (method !== "GET") return Response.json({ revoked: 1, ok: true });
    if (path === "/api/v1/me") return Response.json(USER);
    if (path === "/api/v1/me/logins") return Response.json(LOGINS);
    if (path === "/api/v1/me/sessions") return Response.json(SESSIONS);
    if (path === "/api/v1/me/profile") return Response.json(currentProfile);
    if (path === "/api/v1/login-options") return Response.json(OPTIONS);
    throw new Error(`Unexpected fixture read: ${path}`);
  }));
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });
function view(kind: "login" | "account" | "profile", url?: string, me: typeof USER | null = USER) {
  const client = makeQueryClient(); client.setQueryData(["me"], me); client.setQueryData(["me", "profile", USER.id], currentProfile); client.setQueryData(["me", "logins", USER.id], LOGINS); client.setQueryData(["me", "sessions", USER.id], SESSIONS); client.setQueryData(["login-options"], OPTIONS);
  const Component = kind === "login" ? LoginPage : kind === "profile" ? Profile : Account;
  const router = createMemoryRouter([{ path: "*", element: <Component loaderData={{ userId: USER.id, dehydratedState: dehydrate(client) }} /> }], { initialEntries: [url ?? (kind === "login" ? "/login" : `/settings/${kind}`)] });
  render(<QueryClientProvider client={client}><RouterProvider router={router} /></QueryClientProvider>);
  return { client, router };
}
function FirstCommit({ first, children }: { first: string[]; children: ReactNode }) {
  useLayoutEffect(() => {
    first.push(document.body.textContent ?? "", ...Array.from(document.querySelectorAll("input, textarea"), input => (input as HTMLInputElement).value));
  }, [first]);
  return children;
}

test.each(["profile", "account"] as const)("settings navigation marks only %s current", view => {
  render(<MemoryRouter><SettingsNavigation view={view} /></MemoryRouter>);
  const nav = screen.getByRole("navigation", { name: m.ui_account_navigation() });
  expect(nav.querySelectorAll('[aria-current="page"]')).toHaveLength(1); expect(nav.querySelector('[aria-current="page"]')?.getAttribute("href")).toBe(`/settings/${view}`);
});
function openAlternativeSignIn() {
  const details = screen.getByText(m.ui_login_quick_methods()).closest("details")!;
  details.open = true;
  return details;
}

test("signup exposes four methods and reuses the code forms without sending anything", async () => {
  const { client } = view("login", "/login?next=%2Fcharts%2F1", null);
  const signup = within(screen.getByRole("region", { name: m.signup_title() }));
  expect(signup.getAllByRole("button")).toHaveLength(4);
  for (const name of [m.signup_qq(), m.signup_email()]) {
    expect((signup.getByRole("button", { name }) as HTMLButtonElement).disabled).toBe(true);
  }
  await act(async () => {
    client.setQueryData(["login-options"], { ...OPTIONS, qq: { available: true, botQq: "10001" }, email: { available: true } });
  });
  for (const [name, label, send] of [
    [m.signup_qq(), m.login_qq_number(), m.login_qq_send()],
    [m.signup_email(), m.login_email_address(), m.login_email_send()],
  ] as const) {
    const button = signup.getByRole("button", { name });
    await waitFor(() => expect((button as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(button);
    const panel = within(screen.getByRole("tabpanel"));
    await waitFor(() => expect(document.activeElement).toBe(panel.getByLabelText(label)));
    expect(panel.getByRole("button", { name: send })).toBeTruthy();
    expect(screen.queryByLabelText(m.login_password_username())).toBeNull();
  }
  expect(requests.filter(request => request.method !== "GET")).toEqual([]);
  expect(actions.social).not.toHaveBeenCalled();
});

test.each(["Google", "AWMC"])("%s signup preserves the destination and onboards new accounts only", async name => {
  actions.social.mockResolvedValueOnce({ error: { code: "invalid_code" } });
  view("login", "/login?next=%2Fcharts%2F1", null);
  const signup = within(screen.getByRole("region", { name: m.signup_title() }));
  fireEvent.click(signup.getByRole("button", { name }));
  const provider = name.toLowerCase();
  await waitFor(() => expect(actions.social).toHaveBeenCalledWith({
    provider, callbackURL: `/charts/1#login=${provider}`,
    newUserCallbackURL: `/onboarding?next=%2Fcharts%2F1#login=${provider}`,
    errorCallbackURL: "/login?next=%2Fcharts%2F1",
  }));
});

test.each([
  ["QQ", "tab", () => "QQ"],
  ["Google", "button", m.login_google],
  ["AWMC", "button", m.login_awmc],
] as const)("%s has a decorative icon without changing its accessible name", (_provider, role, label) => {
  view("login", "/login", null);
  openAlternativeSignIn();
  const control = screen.getByRole(role, { name: label() });
  expect(control.querySelector('img[alt=""], svg[aria-hidden="true"]')).not.toBeNull();
  expect(within(control).queryByRole("img")).toBeNull();
});

test("external login transport failure recovers its button and preserves a safe reauthentication return", async () => {
  actions.social.mockRejectedValueOnce(new Error("network"));
  view("login", "/login?reauth=1&next=%2Fcharts%2F1&error=state_mismatch");
  openAlternativeSignIn();
  fireEvent.click(screen.getByRole("button", { name: m.login_google() }));
  await waitFor(() => expect((screen.getByRole("button", { name: m.login_google() }) as HTMLButtonElement).disabled).toBe(false));
  expect(actions.social).toHaveBeenCalledWith({ provider: "google", callbackURL: "/charts/1#login=google", newUserCallbackURL: "/onboarding?next=%2Fcharts%2F1#login=google", errorCallbackURL: "/login?next=%2Fcharts%2F1&reauth=1" });
  expect(screen.getByText(m.error_unknown())).toBeTruthy(); expect(screen.getByText(m.error_social_failed())).toBeTruthy();
});
test("unsafe login destination is never sent to the authorization provider", async () => {
  actions.social.mockResolvedValue({ error: { code: "invalid_code" } }); view("login", "/login?next=https%3A%2F%2Fevil.test%2Fsecret", null);
  openAlternativeSignIn();
  fireEvent.click(screen.getByRole("button", { name: m.login_awmc() })); await waitFor(() => expect(actions.social).toHaveBeenCalled());
  const payload = actions.social.mock.calls[0]![0]; expect(payload.callbackURL).toBe("/#login=awmc"); expect(JSON.stringify(payload)).not.toContain("evil.test");
});
test("login mounts only the chosen form and honors existing method links", async () => {
  view("login", "/login?reauth=1#login-qq", null);
  expect(screen.queryByRole("region", { name: m.signup_title() })).toBeNull();
  const tabs = screen.getByRole("tablist", { name: m.ui_auth_navigation() });
  const qq = within(tabs).getByRole("tab", { name: "QQ" });
  const password = within(tabs).getByRole("tab", { name: m.login_password_label() });
  expect(qq.getAttribute("aria-selected")).toBe("true");
  expect(screen.queryByLabelText(m.login_password_username())).toBeNull();
  expect(within(tabs).queryByRole("tab", { name: m.ui_login_email_method() })).toBeNull();
  fireEvent.click(password);
  await screen.findByLabelText(m.login_password_username());
  expect(password.getAttribute("aria-selected")).toBe("true");
  expect(screen.queryByText(m.login_qq_unavailable())).toBeNull();
});

test("passkey rejection remains visible after closing other methods and recovers the sign-in control", async () => {
  actions.passkey.mockRejectedValue(new Error("transport"));
  view("login");
  const alternatives = openAlternativeSignIn();
  fireEvent.click(screen.getByRole("button", { name: m.login_passkey_sign_in() }));
  alternatives.open = false;
  const feedback = await screen.findByText(m.error_unknown());
  expect(alternatives.contains(feedback)).toBe(false);
  alternatives.open = true;
  expect((screen.getByRole("button", { name: m.login_passkey_sign_in() }) as HTMLButtonElement).disabled).toBe(false);
});
test("anonymous login offers passkey sign-in but no enrollment controls", () => {
  view("login", "/login", null);
  const alternatives = openAlternativeSignIn();
  expect(within(alternatives).getByRole("button", { name: m.login_passkey_sign_in() })).toBeTruthy();
  expect(alternatives.querySelector("#login-passkey summary")).toBeNull();
  expect(alternatives.querySelector('input[name="nickname"]')).toBeNull();
});
test.each(["account", "profile"] as const)("retained %s content is hidden after an account switch", async kind => {
  const { client } = view(kind);
  expect(screen.getByRole("heading", { level: 1 })).toBeTruthy();
  await act(async () => { client.setQueryData(["me"], { ...USER, id: "another-account", publicId: "2" }); });
  await waitFor(() => expect(screen.queryByRole("heading", { level: 1 })).toBeNull()); expect(document.body.textContent).not.toContain("owner@example.test"); expect(document.body.textContent).not.toContain("Private profile draft");
});
test.each(["profile", "account"] as const)("fresh %s loader never renders retained data from the previous identity", async kind => {
  const nextUser = { ...USER, id: "next-owner", publicId: "2", name: "Next creator" };
  const nextProfile = { ...PROFILE, name: nextUser.name, bio: "Next account biography" };
  const nextLogins = { accounts: [{ ...LOGINS.accounts[0]!, id: "next-google", email: "next@example.test" }], passkeys: [] };
  const nextSessions = { sessions: [{ ...SESSIONS.sessions[0]!, browser: "Next device" }] };
  vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => {
    const path = new URL(input instanceof Request ? input.url : String(input)).pathname;
    const bodies: Record<string, unknown> = { "/api/v1/me": nextUser, "/api/v1/me/profile": nextProfile, "/api/v1/me/logins": nextLogins, "/api/v1/me/sessions": nextSessions, "/api/v1/login-options": OPTIONS };
    if (!(path in bodies)) throw new Error(`Unexpected identity fixture read: ${path}`);
    return Response.json(bodies[path]);
  }));
  const client = makeQueryClient(); client.setQueryData(["me"], nextUser);
  for (const [key, value] of [["profile", PROFILE], ["logins", LOGINS], ["sessions", SESSIONS]] as const) {
    // 兼容旧版本留下的全局键，同时保留当前版本账号 A 的独立缓存。
    client.setQueryData(["me", key], value, { updatedAt: 1 });
    client.setQueryData(["me", key, USER.id], value, { updatedAt: 1 });
  }
  const context = new RouterContextProvider(); context.set(apiContext, api); context.set(queryClientContext, makeQueryClient());
  const args = { context, url: new URL(`https://community.test/settings/${kind}`), params: {} };
  const data = kind === "profile"
    ? await profileLoader(args as unknown as Parameters<typeof profileLoader>[0])
    : await accountLoader(args as unknown as Parameters<typeof accountLoader>[0]);
  const Component = kind === "profile" ? Profile : Account;
  const first: string[] = [];
  const router = createMemoryRouter([{ path: "*", element: <FirstCommit first={first}><Component loaderData={data} /></FirstCommit> }], { initialEntries: [`/settings/${kind}`] });
  render(<QueryClientProvider client={client}><RouterProvider router={router} /></QueryClientProvider>);
  expect(first.join(" ")).not.toContain("owner@example.test"); expect(first.join(" ")).not.toContain("Private profile draft"); expect(first.join(" ")).not.toContain("Other browser");
  if (kind === "profile") {
    expect(first).toContain(nextUser.name); expect(first).toContain(nextProfile.bio);
    expect(await screen.findByDisplayValue(nextUser.name)).toBeTruthy(); expect(screen.getByDisplayValue(nextProfile.bio)).toBeTruthy(); expect(screen.queryByDisplayValue(PROFILE.name)).toBeNull();
  } else {
    expect(first.join(" ")).toContain("next@example.test"); expect(await screen.findByText("next@example.test", { exact: false })).toBeTruthy(); expect(screen.getByText("Next device", { exact: false })).toBeTruthy();
  }
  expect(document.body.textContent).not.toContain("owner@example.test"); expect(document.body.textContent).not.toContain("Private profile draft");
});
test.each([new Error("offline"), undefined, null])("sign-out transport rejection (%s) leaves the session and device data intact", async failure => {
  actions.signOut.mockRejectedValue(failure); view("account"); fireEvent.click(screen.getByRole("button", { name: m.settings_sign_out() }));
  await screen.findByText(m.error_unknown()); expect(actions.clearImports).not.toHaveBeenCalled(); expect(screen.getByText("owner@example.test", { exact: false })).toBeTruthy(); expect((screen.getByRole("button", { name: m.settings_sign_out() }) as HTMLButtonElement).disabled).toBe(false);
});
test("revoking a device targets only its actual session and keeps the current device actionless", async () => {
  view("account"); expect(screen.getAllByRole("button", { name: m.settings_revoke() })).toHaveLength(1); fireEvent.click(screen.getByRole("button", { name: m.settings_revoke() }));
  await waitFor(() => expect(requests.filter(r => r.method === "DELETE").map(r => r.path)).toEqual(["/api/v1/me/sessions/other-device"])); expect(screen.getByText(m.settings_device_current())).toBeTruthy();
});
test("last-login-method rejection retains the binding and exposes the real safeguard", async () => {
  actions.unlink.mockResolvedValue({ error: { code: "LAST_LOGIN_METHOD" } }); view("account"); fireEvent.click(screen.getByRole("button", { name: m.settings_unlink() }));
  await screen.findByText(m.error_last_login_method()); expect(actions.unlink).toHaveBeenCalledWith({ accountId: "google-owned" }); expect(screen.getByText("owner@example.test", { exact: false })).toBeTruthy(); expect((screen.getByRole("button", { name: m.settings_delete_submit() }) as HTMLButtonElement).disabled).toBe(true);
});
test("dashboard filter changes retain independent ticket context and reset pagination", () => {
  expect(dashFilterHref("/dash/reports", "?status=open&ticket=ticket-one&cursor=old", { status: "all" })).toBe("/dash/reports?status=all&ticket=ticket-one");
});
test("dashboard pager retains scope and refuses history from another filter", () => {
  render(<MemoryRouter initialEntries={[{ pathname: "/dash/users", search: "?status=active&cursor=10", state: { dashScope: "/dash/users?status=other", cursors: ["999"] } }]}><DashPager base="/dash/users" nextCursor="20" /></MemoryRouter>);
  expect(screen.getByRole("link", { name: m.chart_previous() }).getAttribute("href")).toBe("/dash/users?status=active"); expect(screen.getByRole("link", { name: m.chart_next() }).getAttribute("href")).toBe("/dash/users?status=active&cursor=20");
});
test("mobile dashboard navigation names its actual current section", () => {
  render(<MemoryRouter initialEntries={["/en/dash/status"]}><DashboardNavigation /></MemoryRouter>); expect(screen.getByRole("button", { name: `${m.dash_title()} · ${m.dash_status()}` })).toBeTruthy();
});
test("dashboard root hides an old administrator's outlet after identity change", async () => {
  const client = makeQueryClient(); client.setQueryData(["me"], USER); const Page = Dash as unknown as ComponentType<{ loaderData: { publicId: string } }>;
  const router = createMemoryRouter([{ path: "*", element: <Page loaderData={{ publicId: "1" }} /> }]); render(<QueryClientProvider client={client}><RouterProvider router={router} /></QueryClientProvider>);
  expect(screen.getByRole("heading", { level: 1 })).toBeTruthy(); await act(async () => { client.setQueryData(["me"], { ...USER, id: "other-admin", publicId: "2" }); }); await waitFor(() => expect(screen.queryByRole("heading", { level: 1 })).toBeNull());
});
test("admin list search reflects the URL, preserves ticket context and leaves pagination out of the form", () => {
  const client = makeQueryClient(); client.setQueryData(["me"], USER);
  const Page = DashLists as unknown as ComponentType<{ loaderData: unknown }>;
  const router = createMemoryRouter([{ path: "*", element: <Page loaderData={{ userId: USER.id, lists: { items: [], nextCursor: "next" }, reports: { items: [] }, status: { ready: true, lists: 0, publications: 0, pendingControls: 0 } }} /> }], { initialEntries: ["/dash/lists?q=needle&status=all&publicId=7&ticket=focused&cursor=old"] });
  render(<QueryClientProvider client={client}><RouterProvider router={router} /></QueryClientProvider>);
  const form = screen.getByRole("search", { name: m.library_find() }); expect((within(form).getByRole("searchbox") as HTMLInputElement).value).toBe("needle"); expect(form.querySelector('[name="cursor"]')).toBeNull();
  for (const [name, value] of [["status", "all"], ["publicId", "7"], ["ticket", "focused"]]) expect(form.querySelector(`[name="${name}"]`)?.getAttribute("value")).toBe(value);
  const next = new URL(screen.getByRole("link", { name: m.library_more() }).getAttribute("href")!, "https://community.test"); expect(next.searchParams.get("q")).toBe("needle"); expect(next.searchParams.get("ticket")).toBe("focused"); expect(next.searchParams.get("cursor")).toBe("next");
});

function mockCoordinates(getCurrentPosition: Geolocation["getCurrentPosition"]) {
  vi.spyOn(navigator, "geolocation", "get").mockReturnValue({
    getCurrentPosition, clearWatch: vi.fn(), watchPosition: vi.fn(),
  });
}

test("location previews follow the selected precision and do not save or enable public display", async () => {
  const getCurrentPosition = vi.fn();
  mockCoordinates(getCurrentPosition);
  view("profile");
  expect(getCurrentPosition).not.toHaveBeenCalled();
  expect(requests).toHaveLength(0);

  fireEvent.click(screen.getByRole("button", { name: m.profile_location_ip() }));
  await screen.findByText(m.profile_location_preview({ place: "日本" }));
  expect(screen.queryByText(/Shinjuku/u)).toBeNull();
  const precision = screen.getByRole("combobox", { name: m.profile_live_precision() });
  fireEvent.change(precision, { target: { value: "city" } });
  expect(screen.getByText(m.profile_location_preview({ place: "日本 · Tokyo · Shinjuku" }))).toBeTruthy();
  expect((screen.getByRole("checkbox", { name: m.profile_live_show_location() }) as HTMLInputElement).checked).toBe(false);
  expect(requests).toEqual([{ path: "/api/v1/me/profile/location/ip", method: "POST", body: {} }]);
  expect(getCurrentPosition).not.toHaveBeenCalled();
});

function mockTokyoCoordinates() {
  const handler = vi.fn((success: PositionCallback) => success({
    coords: { latitude: 35.68, longitude: 139.69 }, timestamp: 0,
  } as GeolocationPosition));
  mockCoordinates(handler);
  return handler;
}

test.each([false, true])("GPS remains local and offers only a country with previously saved consent (%s)", async shared => {
  lookupGpsRegionCode.mockResolvedValueOnce("JP");
  const getCurrentPosition = mockTokyoCoordinates();
  currentProfile.liveProfile = { ...currentProfile.liveProfile, country: shared, precision: "city" };
  view("profile");
  fireEvent.click(screen.getByRole("button", { name: m.profile_location_gps() }));
  await screen.findByText(m.profile_location_preview({ place: "日本" }));
  expect(getCurrentPosition).toHaveBeenCalledTimes(1);
  expect(lookupGpsRegionCode).toHaveBeenCalledWith(35.68, 139.69, expect.any(AbortSignal));
  if (shared) expect(refreshProfileObservation).toHaveBeenCalledExactlyOnceWith(USER.id, "JP", expect.any(AbortSignal));
  else expect(refreshProfileObservation).not.toHaveBeenCalled();
  expect(requests).toHaveLength(0);
});

test("an explicitly refreshed IP preview uses only existing saved location permission", async () => {
  currentProfile.liveProfile = { ...currentProfile.liveProfile, country: true, precision: "region" };
  view("profile");

  fireEvent.click(screen.getByRole("button", { name: m.profile_location_ip() }));
  await screen.findByText(m.profile_location_preview({ place: "日本 · Tokyo" }));
  expect(refreshProfileObservation).toHaveBeenCalledExactlyOnceWith(USER.id, undefined, expect.any(AbortSignal));
  expect(requests).toEqual([{ path: "/api/v1/me/profile/location/ip", method: "POST", body: {} }]);
});

test("denied GPS and unknown IP leave public visibility off", async () => {
  mockCoordinates((_success, fail) => fail?.({ code: 1 } as GeolocationPositionError));
  ipLocation = { countryCode: null, region: null, city: null };
  view("profile");

  fireEvent.click(screen.getByRole("button", { name: m.profile_location_gps() }));
  await screen.findByText(m.profile_location_denied());
  expect(lookupGpsRegionCode).not.toHaveBeenCalled();

  fireEvent.click(screen.getByRole("button", { name: m.profile_location_ip() }));
  await screen.findByText(m.profile_location_no_match());
  expect((screen.getByRole("checkbox", { name: m.profile_live_show_location() }) as HTMLInputElement).checked).toBe(false);
  expect(refreshProfileObservation).not.toHaveBeenCalled();
});

test("turning visibility off discards a previous GPS request", async () => {
  const result = Promise.withResolvers<string>();
  lookupGpsRegionCode.mockReturnValueOnce(result.promise);
  mockTokyoCoordinates();
  currentProfile.liveProfile = { ...currentProfile.liveProfile, country: true };
  view("profile");

  fireEvent.click(screen.getByRole("button", { name: m.profile_location_gps() }));
  await waitFor(() => expect(lookupGpsRegionCode).toHaveBeenCalled());
  const [,, signal] = lookupGpsRegionCode.mock.calls[0]! as [number, number, AbortSignal];
  expect(signal.aborted).toBe(false);
  fireEvent.click(screen.getByRole("checkbox", { name: m.profile_live_show_location() }));
  expect(signal.aborted).toBe(true);
  await act(async () => result.resolve("JP"));
  expect(screen.queryByText(m.profile_location_preview({ place: "日本" }))).toBeNull();
  expect(refreshProfileObservation).not.toHaveBeenCalled();
  expect(requests).toHaveLength(0);
});

test("saving publishes only independently changed controls and no looked-up values", async () => {
  lookupGpsRegionCode.mockResolvedValueOnce("JP");
  mockTokyoCoordinates();
  view("profile");
  fireEvent.click(screen.getByRole("checkbox", { name: m.profile_live_show_location() }));
  fireEvent.click(screen.getByRole("checkbox", { name: m.profile_live_show_os() }));
  fireEvent.change(screen.getByRole("combobox", { name: m.profile_live_precision() }), { target: { value: "region" } });
  fireEvent.click(screen.getByRole("button", { name: m.profile_location_gps() }));
  await screen.findByText(m.profile_location_preview({ place: "日本" }));
  expect(refreshProfileObservation).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: m.profile_save() }));
  await waitFor(() => expect(requests.filter(request => request.method === "PATCH")).toEqual([{
    path: "/api/v1/me/profile", method: "PATCH",
    body: { name: PROFILE.name, bio: PROFILE.bio, liveProfile: { country: true, os: true, precision: "region" } },
  }]));
});

test("profile displays only coarse names for the current device without an API request", async () => {
  const userAgent = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.1.2 Safari/537.36";
  vi.spyOn(navigator, "userAgent", "get").mockReturnValue(userAgent);
  view("profile");
  expect(screen.queryByLabelText(m.settings_device_current())).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: m.profile_device_preview() }));
  const device = await screen.findByLabelText(m.settings_device_current());
  expect(within(device).getByText(m.profile_device_os())).toBeTruthy();
  expect(within(device).getByText(m.profile_device_browser())).toBeTruthy();
  await within(device).findByText("Windows");
  expect(within(device).getByText("Chrome")).toBeTruthy();
  expect(device.textContent).not.toContain("143.0.1.2");
  expect(device.textContent).not.toContain(userAgent);
  expect(requests).toHaveLength(0);
});

test("an unrecognized browser stays unknown independently of the OS", async () => {
  vi.spyOn(navigator, "userAgent", "get").mockReturnValue("DeviceSentinel/123 (Windows NT 10.0)");
  view("profile");
  expect(screen.queryByLabelText(m.settings_device_current())).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: m.profile_device_preview() }));
  const device = await screen.findByLabelText(m.settings_device_current());
  await within(device).findByText(m.profile_device_unknown());
  expect(within(device).getByText("Windows")).toBeTruthy();
  expect(device.textContent).not.toContain("DeviceSentinel");
});
