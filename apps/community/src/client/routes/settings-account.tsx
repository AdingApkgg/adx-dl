import { Checkbox } from "@/client/components/ui/form-controls";
import { MotionSurface } from "../components/motion-ui";
import {clearDeviceImports} from "../imports/provider";
import { Alert } from "@/client/components/ui/alert";
import { Button } from "@/client/components/ui/button";
import { Input } from "@/client/components/ui/input";
import { toast } from "@/client/components/ui/sonner";
import { dehydrate, HydrationBoundary, useQuery, useQueryClient } from "@tanstack/react-query";
import { type FormEvent, useId, useState } from "react";
import { useLocation, useSearchParams } from "react-router";

import { m } from "@/paraglide/messages.js";
import { getLocale, localizeHref } from "@/paraglide/runtime.js";
import { expectOk, okJson } from "@/shared/api-client";
import { htmlLang } from "@/shared/i18n/locale";
import { apiContext, queryClientContext } from "@/shared/router-context";

import { SettingsNavigation } from "../components/settings-navigation";
import { PageTitle, textLinkClass } from "../components/page-title";
import { EmailLoginForm, PasswordSettingsForm, TotpEnrollment } from "../components/local-login-form";
import { isReauthError, QqCodeForm } from "../components/qq-code-form";
import { accountErrorRedirect } from "../lib/account-errors";
import { clearUploadRecords } from "../lib/file-upload";
import { authClient } from "../lib/auth-client";
import { errorMessage } from "../lib/auth-errors";
import { getBrowserApi, getRenderApi, jsonRequest } from "../lib/browser";
import { loginHref, requireUser } from "../lib/require-user";
import { useHydrated } from "../lib/use-hydrated";
import { useViewerTimeZone } from "../lib/local-time";
import { loginsQuery, sessionsQuery } from "../queries/account";
import { loginOptionsQuery } from "../queries/login-options";
import { meQuery } from "../queries/me";
import type { Route } from "./+types/settings-account";

export async function loader({ context, url }: Route.LoaderArgs) {
  const user = await requireUser(context, url);
  const queryClient = context.get(queryClientContext);
  const api = context.get(apiContext);
  await Promise.all([
    queryClient.query(loginsQuery(api, user.id)),
    queryClient.query(sessionsQuery(api, user.id)),
    queryClient.query(loginOptionsQuery(api)),
  ]);
  return { userId: user.id, dehydratedState: dehydrate(queryClient) };
}

export function meta() {
  return [
    { title: `${m.settings_account_title()} - ${m.site_name()}` },
    { name: "robots", content: "noindex" },
  ];
}

export default function SettingsAccount({ loaderData }: Route.ComponentProps) {
  return (
    <HydrationBoundary state={loaderData.dehydratedState}>
      <SettingsContent key={loaderData.userId} userId={loaderData.userId} />
    </HydrationBoundary>
  );
}

type Failure = { message: string; reauth: boolean };

// "重新登录"的链接、QQ 绑定的重新登录链接和未登录时的跳转，登录后都回到这个地址（当前页）。去掉 error：它是一次性的
// 提示（Google 绑定失败的原因），带回来的话旧的错误提示会一直显示。welcome 是 1b 给新用户的欢迎语参数（1c 起新用户
// 先去首次登录引导页），旧链接里可能还带着，一并去掉。
export function returnPath(pathname: string, search: string): string {
  const params = new URLSearchParams(search);
  params.delete("error");
  params.delete("welcome");
  const rest = params.toString();
  return rest ? `${pathname}?${rest}` : pathname;
}

// 登录方式、登录设备的列表：一行一项，按钮靠右。
const listClass = "divide-y border-y";
const rowClass = "community-account-row";

// 设备名来自 User-Agent，构造出来的可以有上千个字符：每个名字最多显示 64 个字符，超出的换成省略号。
// 按字符（码点）数截，边界上的表情符号不会被劈成半个。
const DEVICE_NAME_MAX = 64;

function clipDeviceName(name: string | null): string | null {
  const chars = name ? Array.from(name) : [];
  return chars.length > DEVICE_NAME_MAX ? `${chars.slice(0, DEVICE_NAME_MAX).join("")}…` : name;
}

function SettingsContent({ userId }: { userId: string }) {
  const api = getRenderApi();
  const queryClient = useQueryClient();
  const location = useLocation();
  const [params] = useSearchParams();
  const hydrated = useHydrated();
  const timeZone = useViewerTimeZone();
  const { data: me } = useQuery(meQuery(api));
  const { data: logins } = useQuery({ ...loginsQuery(api, userId), enabled: me?.id === userId && me.status === "active" });
  const { data: sessions } = useQuery({ ...sessionsQuery(api, userId), enabled: me?.id === userId && me.status === "active" });
  const { data: options } = useQuery(loginOptionsQuery(api));
  const [failure, setFailure] = useState<Failure | null>(null);
  const [pending, setPending] = useState(false);
  // 申请注销成功后的清除时间：这时已经退出登录，整页换成结果提示。
  const [deletedAt, setDeletedAt] = useState<string | null>(null);
  const here = returnPath(location.pathname, location.search);
  const callbackMessage = params.get("error") ? errorMessage(params.get("error")) : null;

  const locale = htmlLang(getLocale());
  const formatDate = (iso: string | null) =>
    hydrated && iso ? new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeZone }).format(new Date(iso)) : "";
  const placeName = (country: string | null) =>
    country
      ? hydrated
        ? (new Intl.DisplayNames([locale], { type: "region" }).of(country) ?? country)
        : ""
      : m.settings_device_unknown_place();

  // 所有按钮共用：出错时翻译成文案；未登录跳去登录页、账号正在注销跳去注销提示页（spec 第 11.4 节）；
  // 要求刚登录的给出"重新登录"链接。
  // 成功和出错都刷新列表：出错时那一行可能已经在别处被删掉了。成功时用 toast 显示 success（spec 第 7.3 节），
  // 出错仍然显示在页面上。
  async function run(action: () => Promise<unknown>, success?: () => string) {
    setPending(true);
    setFailure(null);
    try {
      const outcome = await action();
      const error = outcome && typeof outcome === "object" && "error" in outcome ? outcome.error : null;
      if (error) {
        throw error;
      }
      await queryClient.invalidateQueries({ queryKey: ["me"] });
      if (success) {
        toast.success(success());
      }
    } catch (error) {
      const target = accountErrorRedirect(error, here);
      if (target) {
        window.location.assign(target);
        return;
      }
      // 比如在别处已经被踢掉的会话，再点"下线"会得到 404：不刷新的话那一行一直留着。
      void queryClient.invalidateQueries({ queryKey: ["me"] });
      const message = errorMessage(error);
      if (message) {
        setFailure({ message, reauth: isReauthError(error) });
      }
    } finally {
      setPending(false);
    }
  }

  async function revokeOthers() {
    const res = await expectOk(await getBrowserApi().api.v1.me.sessions["revoke-others"].$post(undefined, jsonRequest));
    const body = await res.json();
    // 响应类型里还有 403 的 { error }：expectOk 已经把非 2xx 都抛掉了，这里只是让类型收窄到成功的那种。
    if ("revoked" in body) {
      toast.success(m.settings_revoked_others({ count: body.revoked }));
    }
  }

  // 退出登录失败（限流、5xx、断网）时留在本页并提示：会话和 Cookie 都还在，不能让用户以为已经退出、
  // 还把他送回首页（公用电脑上这是一个用户以为已经结束的活会话）。成功时页面马上离开，不用恢复 pending。
  async function signOut() {
    setPending(true);
    setFailure(null);
    try {
      const { error } = await authClient.signOut();
      if (error) throw error;
    } catch (failure) {
      setFailure({ message: errorMessage(failure) ?? m.error_unknown(), reauth: false });
      setPending(false);
      return;
    }
    await clearDeviceImports();
    if (me) clearUploadRecords(me.id);
    window.location.assign(localizeHref("/"));
  }

  if (deletedAt) {
    return <DeletionStarted purgeAt={deletedAt} />;
  }
  if (!me || me.id !== userId || me.status !== "active" || !logins || !sessions || !options) {
    return null;
  }
  const passwordLogin = logins.accounts.find(item => item.provider === "password");
  // 常规设置按任务分组，危险操作单独收在页尾。
  return (
    <main className="community-settings-page space-y-6">
      <PageTitle description={m.ui_account_security_hint()}>{m.settings_account_title()}</PageTitle>
      <SettingsNavigation view="account" />
      <div className="space-y-2 border-b pb-4 text-base"><div className="flex flex-wrap justify-between gap-3"><p className="break-words font-medium">{me.name}</p><span className="text-muted-foreground">{m.user_page_id({ id: me.publicId ?? me.id })}</span></div><div className="flex flex-wrap gap-x-6 gap-y-2 text-muted-foreground"><p>{m.ui_account_method_count({ count: String(logins.accounts.length + logins.passkeys.length) })}</p><p>{m.ui_account_session_count({ count: String(sessions.sessions.length) })}</p></div></div>
      <nav className="community-content-nav" aria-label={m.ui_content_navigation()}><a href="#account-logins">{m.settings_logins_heading()}</a><a href="#account-devices">{m.settings_devices_heading()}</a><a href="#account-danger">{m.settings_delete_heading()}</a></nav>
      {callbackMessage ? <Alert variant="destructive">{callbackMessage}</Alert> : null}
      {failure ? (
        <Alert variant="destructive">
          <p>
            {failure.message}{" "}
            {failure.reauth ? (
              <a href={loginHref(here, { reauth: "1" })} className={textLinkClass}>
                {m.settings_reauth()}
              </a>
            ) : null}
          </p>
        </Alert>
      ) : null}

      <section id="account-logins" aria-labelledby="account-logins-title" className="space-y-4">
        <header className="space-y-2">
          <h2 id="account-logins-title" className="community-section-title">{m.settings_logins_heading()}</h2>
          <p className="text-base text-muted-foreground">{m.ui_account_methods_hint()}</p>
        </header>
        <div className="space-y-4">
          <ul className={listClass}>
            {logins.accounts.map((item) => (
              <li key={item.id} className={rowClass}>
                <span className="min-w-0 flex-1 break-words">{item.provider === "google"
                  ? item.email
                    ? m.settings_login_google({ email: item.email })
                    : "Google"
                  : item.provider === "awmc"
                    ? "AWMC"
                    : item.provider === "email-otp"
                      ? m.settings_login_email({ email: item.email })
                      : item.provider === "totp"
                        ? m.login_totp_heading()
                        : item.provider === "password"
                          ? m.settings_password_label({ username: item.username })
                          : item.nickname
                    ? m.settings_login_qq({ nickname: item.nickname, number: item.maskedQq })
                    : m.settings_login_qq_number({ number: item.maskedQq })}</span>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={pending}
                  onClick={() => run(() => authClient.unlinkAccount({ accountId: item.id }), m.toast_unlinked)}
                >
                  {m.settings_unlink()}
                </Button>
              </li>
            ))}
            {logins.passkeys.map((item) => (
              <li key={item.id} className={rowClass}>
                <span className="min-w-0 flex-1 break-words">{item.name ?? m.settings_passkey_default_name()} · {m.settings_passkey_added({ date: formatDate(item.createdAt) })} ·{" "}
                {item.lastUsedAt
                  ? m.settings_passkey_last_used({ date: formatDate(item.lastUsedAt) })
                  : m.settings_passkey_never_used()}</span>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={pending}
                  onClick={() => run(() => authClient.passkey.deletePasskey({ id: item.id }), m.toast_passkey_removed)}
                >
                  {m.settings_remove_passkey()}
                </Button>
              </li>
            ))}
          </ul>
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              variant="secondary"
              disabled={pending}
              onClick={() =>
                run(() =>
                  authClient.linkSocial({
                    provider: "google",
                    callbackURL: localizeHref("/settings/account"),
                    errorCallbackURL: localizeHref("/settings/account"),
                  })
                )
              }
            >
              {m.settings_link_google()}
            </Button>
            {options.awmc?.available ? (
              <Button type="button" variant="secondary" disabled={pending} onClick={() => run(() => authClient.linkSocial({
                provider: "awmc", callbackURL: localizeHref("/settings/account"), errorCallbackURL: localizeHref("/settings/account"),
              }))}>{m.settings_link_awmc()}</Button>
            ) : null}
            {/* 不传 name：它会同时变成系统密码管理器里显示的账号名和存下来的标签。 */}
            <Button
              type="button"
              variant="secondary"
              disabled={pending}
              onClick={() => run(() => authClient.passkey.addPasskey(), m.toast_passkey_added)}
            >
              {m.settings_add_passkey()}
            </Button>
          </div>
          <details className="border-t pt-4">
            <summary className="min-h-9 cursor-pointer content-center text-base font-medium">{m.settings_link_qq()}</summary>
            <div className="pt-3">
              {options.qq.available ? (
                <QqCodeForm
                  siteKey={options.turnstileSiteKey}
                  intent="link"
                  reauthHref={loginHref(here, { reauth: "1" })}
                  onVerified={() => {
                    toast.success(m.toast_qq_linked());
                    void queryClient.invalidateQueries({ queryKey: ["me"] });
                  }}
                />
              ) : (
                <p className="text-base text-muted-foreground">{m.login_qq_unavailable()}</p>
              )}
            </div>
          </details>
          <details className="border-t pt-4">
            <summary className="min-h-9 cursor-pointer content-center text-base font-medium">
              {passwordLogin ? m.settings_password_change() : m.settings_password_bind()}
            </summary>
            <div className="pt-3">
              <PasswordSettingsForm username={passwordLogin?.username} reauthHref={loginHref(here, { reauth: "1" })}
                onSaved={() => {
                  toast.success(m.settings_password_saved());
                  void queryClient.invalidateQueries({ queryKey: ["me"] });
                }} />
            </div>
          </details>
          {options.email?.available ? <details className="border-t pt-4">
            <summary className="min-h-9 cursor-pointer content-center text-base font-medium">{m.settings_link_email()}</summary>
            <EmailLoginForm siteKey={options.turnstileSiteKey} intent="link" reauthHref={loginHref(here, { reauth: "1" })}
              onVerified={() => {
                toast.success(m.settings_email_linked());
                void queryClient.invalidateQueries({ queryKey: ["me"] });
              }} />
          </details> : null}
          {options.totp?.available && !logins.accounts.some(item => item.provider === "totp") ? <details className="border-t pt-4">
            <summary className="min-h-9 cursor-pointer content-center text-base font-medium">{m.settings_totp_begin()}</summary>
            <TotpEnrollment reauthHref={loginHref(here, { reauth: "1" })} onEnabled={() => {
              toast.success(m.settings_totp_enabled());
              void queryClient.invalidateQueries({ queryKey: ["me"] });
            }} />
          </details> : null}
        </div>
      </section>

      <section id="account-devices" aria-labelledby="account-devices-title" className="space-y-4 border-t pt-6">
        <header className="space-y-2">
          <h2 id="account-devices-title" className="community-section-title">{m.settings_devices_heading()}</h2>
          <p className="text-base text-muted-foreground">{m.ui_account_devices_hint()}</p>
        </header>
        <div>
          <ul className={listClass}>
            {sessions.sessions.map((item) => (
              <li key={item.id} className={rowClass}>
                <div className="min-w-0 flex-1 break-words text-base">{[clipDeviceName(item.browser), clipDeviceName(item.os)].filter(Boolean).join(" · ") || m.settings_device_unknown()} ·{" "}
                {placeName(item.country)} · {m.settings_device_last_active({ date: formatDate(item.lastActiveAt) })}</div>
                {item.current ? (
                  <strong className="text-base font-medium text-primary">{m.settings_device_current()}</strong>
                ) : (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={pending}
                    onClick={() =>
                      run(
                        async () =>
                          expectOk(await getBrowserApi().api.v1.me.sessions[":id"].$delete({ param: { id: item.id } }, jsonRequest)),
                        m.toast_session_revoked
                      )
                    }
                  >
                    {m.settings_revoke()}
                  </Button>
                )}
              </li>
            ))}
          </ul>
        </div>
        <div>
          <Button type="button" variant="outline" disabled={pending} onClick={() => run(revokeOthers)}>
            {m.settings_revoke_others()}
          </Button>
        </div>
      </section>

      <div>
        <Button type="button" variant="outline" disabled={pending} onClick={signOut}>
          {m.settings_sign_out()}
        </Button>
      </div>

      <div id="account-danger" className="border-t pt-6"><DeleteAccountSection userId={me.id} publicId={me.publicId} here={here} onDeleted={setDeletedAt} /></div>
    </main>
  );
}

type DeleteAccountSectionProps = {
  userId: string;
  publicId?: string | null;
  /** 重新登录后回到的地址。 */
  here: string;
  onDeleted(purgeAt: string): void;
};

// 注销账号（spec 第 10.6 节）。"同时删除内容"默认不勾（spec 选的 B：默认匿名保留）；要照着输入自己的用户 id
// 才能点（用户决定），服务端同样校验。
export function DeleteAccountSection({ userId, publicId, here, onDeleted }: DeleteAccountSectionProps) {
  const queryClient = useQueryClient();
  const [deleteContent, setDeleteContent] = useState(false);
  const [confirmId, setConfirmId] = useState("");
  const [pending, setPending] = useState(false);
  const [failure, setFailure] = useState<Failure | null>(null);
  const deletionId = useId();
  const displayId = publicId ?? userId;
  const confirmed = confirmId.trim() === displayId;

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!confirmed) {
      setFailure({ message: m.error_deletion_confirm_mismatch(), reauth: false });
      return;
    }
    setPending(true);
    setFailure(null);
    try {
      const result = await okJson(
        await getBrowserApi().api.v1.me.deletion.$post({ json: { deleteContent, confirmId: displayId } })
      );
      await clearDeviceImports();
      clearUploadRecords(userId);
      onDeleted(result.purgeAt);
      // 响应已经清掉了会话 Cookie：缓存里的当前用户也要忘掉。不然页头还显示头像菜单，之后在页面里跳转
      // （首页的 clientLoader、布局的 clientMiddleware 都读这份缓存）也仍当成已登录。
      queryClient.setQueryData(meQuery(getBrowserApi()).queryKey, null);
    } catch (error) {
      const target = accountErrorRedirect(error, here);
      if (target) {
        window.location.assign(target);
        return;
      }
      setFailure({ message: errorMessage(error) ?? m.error_unknown(), reauth: isReauthError(error) });
      setPending(false);
    }
  }

  // 警示色的卡片（spec 第 7.5 节）：边框和标题用 destructive，提交按钮是 destructive 样式。
  return (
    <MotionSurface as="section" aria-labelledby={`${deletionId}-title`} className="space-y-4 rounded-md border border-destructive/40 px-6 py-4">
      <header className="space-y-2">
        <h2 id={`${deletionId}-title`} className="community-section-title text-destructive">{m.settings_delete_heading()}</h2>
        <div id={`${deletionId}-help`} className="space-y-2 text-base text-muted-foreground">
          <p>{m.settings_delete_explain()}</p>
          <p id={`${deletionId}-content-help`}>{m.settings_delete_content_default()}</p>
        </div>
      </header>
      <form onSubmit={submit} aria-labelledby={`${deletionId}-title`} aria-describedby={`${deletionId}-help`}>
        <div className="space-y-4">
          <label className="flex items-center gap-2 text-base accent-destructive">
            <Checkbox
              name="deleteContent"
              aria-describedby={`${deletionId}-content-help`}
              checked={deleteContent}
              onChange={(event) => setDeleteContent(event.target.checked)}
            />
            {m.settings_delete_content()}
          </label>
          <label className="grid gap-2 text-base font-medium">
            <span id={`${deletionId}-confirm-label`}>{m.settings_delete_confirm({ id: displayId })}</span>
            <Input
              aria-labelledby={`${deletionId}-confirm-label`}
              name="confirmId"
              value={confirmId}
              onChange={(event) => setConfirmId(event.target.value)}
              autoComplete="off"
              spellCheck={false}
            />
          </label>
          {failure ? (
            <Alert variant="destructive">
              <p>
                {failure.message}{" "}
                {failure.reauth ? (
                  <a href={loginHref(here, { reauth: "1" })} className={textLinkClass}>
                    {m.settings_reauth()}
                  </a>
                ) : null}
              </p>
            </Alert>
          ) : null}
        </div>
        <div className="mt-4 border-t pt-4">
          <Button type="submit" variant="destructive" disabled={pending || !confirmed}>
            {pending ? m.login_working() : m.settings_delete_submit()}
          </Button>
        </div>
      </form>
    </MotionSurface>
  );
}

// 申请成功：这个浏览器已经退出登录（响应清掉了会话 Cookie）。空账号的清除时间就是申请的时刻，几分钟内由 worker 删掉；
// 有内容的账号冷静期到了才删。只在点了按钮之后渲染，日期按本地时区显示不会有 hydrate 前后不一致的问题。
export function DeletionStarted({ purgeAt }: { purgeAt: string }) {
  const timeZone = useViewerTimeZone();
  const at = new Date(purgeAt);
  const scheduled = at.getTime() - Date.now() > 60_000;
  const date = new Intl.DateTimeFormat(htmlLang(getLocale()), { dateStyle: "medium", timeStyle: "short", timeZone }).format(at);
  return (
    <main className="w-full max-w-2xl space-y-6">
      <PageTitle>{m.settings_delete_heading()}</PageTitle>
      <MotionSurface as="section" aria-label={m.settings_delete_done()} className="space-y-4 rounded-md border bg-card px-6 py-4">
        <header className="space-y-2 text-base">
          <p role="status" className="font-medium">{m.settings_delete_done()}</p>
          <p className="text-muted-foreground">
            {scheduled ? m.settings_delete_done_scheduled({ date }) : m.settings_delete_done_immediate()}
          </p>
        </header>
        <div className="border-t pt-4">
          <Button asChild>
            <a href={localizeHref("/")}>{m.settings_delete_home()}</a>
          </Button>
        </div>
      </MotionSurface>
    </main>
  );
}
