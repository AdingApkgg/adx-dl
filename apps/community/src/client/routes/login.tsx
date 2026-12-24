import { Alert } from "@/client/components/ui/alert";
import { Button } from "@/client/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/client/components/ui/tabs";
import { EnvelopeSimpleIcon, GoogleLogoIcon } from "@phosphor-icons/react";
import { dehydrate, HydrationBoundary, useQuery } from "@tanstack/react-query";
import { useCallback, useContext, useEffect, useRef, useState } from "react";
import { Link, redirect, useLocation, useSearchParams } from "react-router";

import { m } from "@/paraglide/messages.js";
import { localizeHref } from "@/paraglide/runtime.js";
import { apiContext, queryClientContext } from "@/shared/router-context";

import { PageTitle } from "../components/page-title";
import { EmailLoginForm, PasswordLoginForm, TotpLoginForm } from "../components/local-login-form";
import { QqCodeForm } from "../components/qq-code-form";
import { authClient } from "../lib/auth-client";
import { errorCodeOf, errorMessage } from "../lib/auth-errors";
import { getRenderApi } from "../lib/browser";
import { safeNextPath } from "../lib/next-path";
import { NonceContext } from "../lib/nonce";
import { googleRedirects, signedInHref } from "../lib/require-user";
import { canonicalLink, localeAlternates, originFrom } from "../lib/seo";
import { loginOptionsQuery } from "../queries/login-options";
import { meQuery } from "../queries/me";
import type { Route } from "./+types/login";

// 当前用户（me）取不到不算出错，和首页一样：429 限流、5xx 时页面照常显示成未登录。
// 登录方式取不到照旧抛错，页面显示 :lang? 布局的错误边界（页头照样在）。
export async function loader({ context, url }: Route.LoaderArgs) {
  const queryClient = context.get(queryClientContext);
  const api = context.get(apiContext);
  const [me] = await Promise.all([
    queryClient.query(meQuery(api)).catch(() => null),
    queryClient.query(loginOptionsQuery(api)),
  ]);
  // 已经登录就直接回去。两种情况例外："重新登录"（reauth=1），用户要的正是一个刚创建的会话；
  // 地址里带着 error，是登录出错回来的（Google 回调的 state 过期这类错误，Better Auth 走全局的
  // errorURL，地址里没有 reauth），跳走了用户就看不到错误提示。
  if (me && url.searchParams.get("reauth") !== "1" && !url.searchParams.get("error")) {
    throw redirect(safeNextPath(url.searchParams.get("next"), localizeHref("/")));
  }
  return { dehydratedState: dehydrate(queryClient), signedIn: Boolean(me) };
}

export function meta({ matches, location }: Route.MetaArgs) {
  const origin = originFrom(matches);
  return [
    { title: `${m.login_title()} - ${m.site_name()}` },
    { name: "description", content: m.login_description() },
    { name: "robots", content: "noindex" },
    canonicalLink(origin, location.pathname),
    ...localeAlternates(origin, location.pathname),
  ];
}

export default function Login({ loaderData }: Route.ComponentProps) {
  return (
    <HydrationBoundary state={loaderData.dehydratedState}>
      <LoginContent signedIn={loaderData.signedIn} />
    </HydrationBoundary>
  );
}

const loginMethods = ["password", "qq", "email", "totp"] as const;
type FormLoginMethod = typeof loginMethods[number];

// 在浏览器解析到按钮之前接住首击。只在当前注册区暂存最后选择，不从链接或存储恢复授权操作。
const signupBoot = `(() => {
  const section = document.currentScript.parentElement;
  const status = section.querySelector("output");
  const message = status.textContent;
  let selected;
  function remember(event) {
    const button = event.target.closest("button");
    if (!button || button.disabled || !section.contains(button)) return;
    event.stopPropagation();
    selected = button;
    status.textContent = button.textContent.trim() + " · " + message;
    status.hidden = false;
  }
  section.addEventListener("click", remember, true);
  section.addEventListener("signup-ready", () => {
    section.removeEventListener("click", remember, true);
    status.hidden = true;
    status.textContent = message;
    if (selected && section.contains(selected) && !selected.disabled) selected.click();
  }, { once: true });
})();`;

function LoginContent({ signedIn }: { signedIn: boolean }) {
  const nonce = useContext(NonceContext);
  const signup = useRef<HTMLElement>(null);
  const { data: options, refetch: refreshOptions, isFetching: refreshingOptions, isRefetchError } = useQuery(loginOptionsQuery(getRenderApi()));
  const [params] = useSearchParams();
  const { hash } = useLocation();
  const [preferredMethod, setPreferredMethod] = useState<FormLoginMethod>("password");
  const forms = useRef<HTMLDivElement>(null);
  const [passkeyError, setPasskeyError] = useState<string | null>(null);
  useEffect(() => {
    setPreferredMethod(loginMethods.find(method => hash === `#login-${method}`) ?? "password");
  }, [hash]);
  useEffect(() => {
    // 等深链接的默认选项处理完，再由原按钮处理用户的选择，沿用表单、限流和 OAuth 回跳逻辑。
    signup.current?.dispatchEvent(new Event("signup-ready"));
  }, []);
  const next = safeNextPath(params.get("next"), localizeHref("/"));
  const reauth = params.get("reauth") === "1";
  const callbackError = params.get("error");
  const callbackMessage = callbackError ? errorMessage(callbackError) : null;
  // 登录成功一律整页跳转：服务端渲染要带着新会话重新取数据。新用户先去首次登录引导页，看完再回 next；
  // 地址的 # 后面带着登录方式，新页面加载后上报统计的 login 事件（lib/analytics.ts）。
  const goAfterQq = useCallback(
    ({ isNewUser }: { isNewUser: boolean }) => window.location.assign(signedInHref(next, "qq", isNewUser)),
    [next]
  );
  // 要用 useCallback：它是自动填充那个 effect 的依赖，每次渲染换一个会让 effect 反复重新挂起。
  const goAfterPasskey = useCallback(
    (isNewUser: boolean) => window.location.assign(signedInHref(next, "passkey", isNewUser)),
    [next]
  );

  if (!options) {
    return null;
  }
  const methods = [
    { id: "password", label: m.login_password_label() },
    { id: "qq", label: "QQ" },
    ...(options.email?.available ? [{ id: "email", label: m.ui_login_email_method() }] : []),
    ...(options.totp?.available ? [{ id: "totp", label: m.ui_login_totp_method() }] : []),
  ];
  const method = methods.some(item => item.id === preferredMethod) ? preferredMethod : "password";

  // 注册和登录共用同一份验证码表单。只切换并聚焦，用户完成验证后才能发码。
  function selectCodeMethod(value: "qq" | "email") {
    setPreferredMethod(value);
    requestAnimationFrame(() => forms.current?.querySelector<HTMLInputElement>(`input[name="${value}"]`)?.focus());
  }

  const signIn = (
    <div ref={forms} className="community-auth-layout">
      <PageTitle description={reauth ? m.login_reauth_notice() : undefined}>{m.login_title()}</PageTitle>
      {callbackMessage ? <Alert role="alert" variant="destructive">{callbackMessage}</Alert> : null}

      <Tabs value={method} onValueChange={value => {
        const selected = loginMethods.find(item => item === value);
        if (selected) setPreferredMethod(selected);
      }} activationMode="manual" className="community-login-methods">
        <TabsList variant="line" aria-label={m.ui_auth_navigation()} className="community-login-tabs">
          {methods.map(item => (
            <TabsTrigger key={item.id} value={item.id}>
              {item.id === "qq" ? <img src="/login-icons/qq.png" alt="" width={16} height={16} className="shrink-0" /> : null}
              {item.label}
            </TabsTrigger>
          ))}
        </TabsList>
        <TabsContent value="password">
          <div id="login-password" className="community-login-panel">
            <PasswordLoginForm siteKey={options.turnstileSiteKey}
              onVerified={() => window.location.assign(signedInHref(next, "password", false))} />
          </div>
        </TabsContent>
        <TabsContent value="qq">
          <div id="login-qq" className="community-login-panel">
            <p className="text-muted-foreground">{options.qq.available
              ? options.qq.botQq ? m.login_qq_add_bot({ bot: options.qq.botQq }) : m.login_qq_console_hint()
              : m.login_qq_unavailable()}</p>
            {options.qq.available ? (
              <QqCodeForm siteKey={options.turnstileSiteKey} intent="login" webauthnAutofill onVerified={goAfterQq} />
            ) : <div className="space-y-2">
              <Button type="button" variant="outline" disabled={refreshingOptions} onClick={() => void refreshOptions()}>
                {refreshingOptions ? m.dash_refreshing() : m.login_qq_retry()}
              </Button>
              {isRefetchError ? <p role="status" className="text-muted-foreground">{m.login_qq_retry_failed()}</p> : null}
            </div>}
          </div>
        </TabsContent>
        {options.email?.available ? <TabsContent value="email">
          <div id="login-email" className="community-login-panel">
            <p className="text-muted-foreground">{m.login_email_hint()}</p>
            <EmailLoginForm siteKey={options.turnstileSiteKey}
              onVerified={isNew => window.location.assign(signedInHref(next, "email", isNew))} />
          </div>
        </TabsContent> : null}
        {options.totp?.available ? <TabsContent value="totp">
          <div id="login-totp" className="community-login-panel">
            <p className="text-muted-foreground">{m.login_totp_hint()}</p>
            <TotpLoginForm siteKey={options.turnstileSiteKey}
              onVerified={() => window.location.assign(signedInHref(next, "totp", false))} />
          </div>
        </TabsContent> : null}
      </Tabs>
      {passkeyError ? <Alert role="alert" variant="destructive">{passkeyError}</Alert> : null}
      <div className="community-login-secondary">
        <details id="login-social" className="community-login-alternatives">
          <summary className="community-login-disclosure">{m.ui_login_quick_methods()}</summary>
          <div className="grid gap-2">
            <SocialSignIn next={next} reauth={reauth} />
            {options.awmc?.available ? <SocialSignIn next={next} reauth={reauth} provider="awmc" /> : null}
            <PasskeySection autofill={method === "qq" && options.qq.available} onSignedIn={goAfterPasskey} setError={setPasskeyError} />
          </div>
        </details>
        {method === "password" ? <p className="text-muted-foreground">{m.login_password_hint()}</p> : null}
      </div>
      <footer className="community-login-footer">
        <Link to={localizeHref("/help")}>{m.site_help()}</Link>
        <Link to={localizeHref("/privacy")}>{m.privacy_link()}</Link>
      </footer>
    </div>
  );

  return (
    <main className="community-auth-page">
      {!reauth && !signedIn ? (
        <section ref={signup} className="community-signup" aria-labelledby="signup-title">
          <h2 id="signup-title">{m.signup_title()}</h2>
          <p className="text-muted-foreground">
            <span>{m.signup_hint()}</span>
            <output hidden suppressHydrationWarning className="text-primary">{m.login_working()}</output>
          </p>
          <script nonce={nonce} suppressHydrationWarning>{signupBoot}</script>
          <div className="community-signup-methods">
            <SocialSignIn next={next} reauth={false} signup />
            <SocialSignIn next={next} reauth={false} provider="awmc" signup disabled={!options.awmc?.available} />
            <Button type="button" variant="outline" disabled={!options.qq.available} onClick={() => selectCodeMethod("qq")}>
              <img src="/login-icons/qq.png" alt="" width={16} height={16} className="shrink-0" />
              {m.signup_qq()}
            </Button>
            <Button type="button" variant="outline" disabled={!options.email?.available} onClick={() => selectCodeMethod("email")}>
              <EnvelopeSimpleIcon size={16} aria-hidden="true" />
              {m.signup_email()}
            </Button>
          </div>
        </section>
      ) : null}
      {signIn}
    </main>
  );
}

function SocialSignIn({ next, reauth, provider = "google", signup, disabled }: {
  next: string; reauth: boolean; provider?: "google" | "awmc"; signup?: boolean; disabled?: boolean;
}) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function signIn() {
    if (pending) return;
    setPending(true);
    setError(null);
    // 跳转到授权提供方；Better Auth 区分新老用户，失败时带 error 返回登录页。
    try {
      const res = await authClient.signIn.social({ provider, ...googleRedirects(next, reauth, provider) });
      if (res.error) { setPending(false); setError(errorMessage(res.error)); }
    } catch (failure) { setPending(false); setError(errorMessage(failure)); }
  }

  const label = provider === "awmc" ? (signup ? "AWMC" : m.login_awmc()) : (signup ? "Google" : m.login_google());
  return (
    <div className="min-w-0 space-y-3">
        <Button type="button" variant="outline" className="w-full" disabled={disabled || pending} onClick={signIn}>
          {provider === "awmc"
            ? <img src="/login-icons/awmc.png" alt="" width={16} height={16} className="shrink-0" />
            : <GoogleLogoIcon size={16} aria-hidden="true" />}
          {pending ? m.login_working() : label}
        </Button>
        {error ? <Alert variant="destructive">{error}</Alert> : null}
    </div>
  );
}

async function conditionalMediationAvailable(): Promise<boolean> {
  const credential = typeof window === "undefined" ? undefined : window.PublicKeyCredential;
  if (!credential || typeof credential.isConditionalMediationAvailable !== "function") {
    return false;
  }
  // 官方文档的示例漏了 await：Promise 永远是真值（调研报告第 2.4 节）。
  try { return await credential.isConditionalMediationAvailable(); }
  catch { return false; }
}

// 这几种错误都发生在用户选中通行密钥之后：挑战（5 分钟）过期了、选中的通行密钥已经被删除、验证没通过。
// 这个请求已经用掉了，要重新挂起一个。选中之前的失败（取选项时的网络错误、429、5xx）不在其中：
// 服务器不可用时重新挂起会一直循环。
const REARM_CODES = new Set(["CHALLENGE_NOT_FOUND", "PASSKEY_NOT_FOUND", "AUTHENTICATION_FAILED"]);

type ConditionalPasskeyOptions = {
  /** false 时不挂起：QQ 登录不可用时页面上没有带 webauthn 的输入框，挂起的请求只会白白用掉一个挑战和限流额度。 */
  enabled: boolean;
  onSignedIn(isNewUser: boolean): void;
  /** 登录出错时的提示；用户取消、被别的操作中止（errorMessage 返回 null）时不调用。 */
  onError(message: string): void;
};

// 浏览器自动填充（Conditional UI）：页面加载后挂起一个请求，用户点 QQ 号输入框时浏览器列出本站的通行密钥。
// 返回 rearm()：点按钮登录会中止这个挂起的请求，登录没有成功结束（出错或用户取消）后调用它，
// 让自动填充恢复；否则自动填充要等到刷新页面才回来。
function useConditionalPasskey({ enabled, onSignedIn, onError }: ConditionalPasskeyOptions): () => void {
  // 当前这一轮 effect 里的 arm。rearm() 借它再挂起一个请求，而不是重新执行 effect：重新执行会把这一轮标成
  // cancelled，要是旧请求其实还挂着（按钮登录在取选项时就失败了，还没中止它），用户之后选中通行密钥，
  // 登录成功的结果会被当成已取消丢掉。
  const armRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    if (!enabled) {
      return;
    }
    let cancelled = false;
    async function arm() {
      // 等待期间可能已经卸载，或者换成了新的一轮（enabled 变了、开发模式的 StrictMode 重复执行）：不能再发起请求。
      // 同一时刻只能有一个 WebAuthn 请求，新的一发起就会中止旧的；已经取消的这一轮抢在后面发起，会把新一轮的中止掉。
      if (!(await conditionalMediationAvailable()) || cancelled) {
        return;
      }
      let res: Awaited<ReturnType<typeof authClient.signIn.passkey>>;
      try { res = await authClient.signIn.passkey({ autoFill: true }); }
      catch (failure) { if (!cancelled) { const message = errorMessage(failure); if (message !== null) onError(message); } return; }
      if (cancelled) {
        return;
      }
      if (res.data) {
        onSignedIn(false);
        return;
      }
      // 用户取消、被按钮登录中止时（errorMessage 返回 null）不提示；其余的和按钮登录一样提示。
      const message = errorMessage(res.error);
      if (message !== null) {
        onError(message);
      }
      const code = errorCodeOf(res.error);
      if (code !== undefined && REARM_CODES.has(code)) {
        void arm();
      }
    }
    armRef.current = () => {
      void arm();
    };
    void arm();
    return () => {
      cancelled = true;
      armRef.current = null;
    };
  }, [enabled, onSignedIn, onError]);

  // 卸载后或者 enabled 为 false 时 armRef 是 null，什么也不做。
  return useCallback(() => armRef.current?.(), []);
}

type PasskeySectionProps = {
  /** 页面上有带 webauthn 的 QQ 号输入框，可以挂起浏览器自动填充。 */
  autofill: boolean;
  onSignedIn(isNewUser: boolean): void;
  setError(message: string | null): void;
};

function PasskeySection({ autofill, onSignedIn, setError }: PasskeySectionProps) {
  const [pending, setPending] = useState(false);
  // 错误提示放在折叠区之外，让 QQ 输入框里的通行密钥自动填充失败时也能看见。
  const rearm = useConditionalPasskey({ enabled: autofill, onSignedIn, onError: setError });

  async function signIn() {
    if (pending) return;
    setPending(true);
    setError(null);
    try {
      const res = await authClient.signIn.passkey();
      if (res.data) { onSignedIn(false); return; }
      setError(errorMessage(res.error));
    } catch (failure) { setError(errorMessage(failure)); }
    finally { setPending(false); }
    // 没有成功结束（出错或用户取消）时恢复原有自动填充。
    rearm();
  }

  return (
    <div id="login-passkey" className="space-y-3">
      <Button type="button" variant="outline" className="w-full" disabled={pending} onClick={signIn}>
        {m.login_passkey_sign_in()}
      </Button>
    </div>
  );
}
