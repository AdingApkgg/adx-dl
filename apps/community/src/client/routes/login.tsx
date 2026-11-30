import { MotionSurface } from "../components/motion-ui";
import { Alert } from "@astrodx/ui/components/alert";
import { Button } from "@astrodx/ui/components/button";
import { CardContent, CardDescription, CardHeader, CardTitle } from "@astrodx/ui/components/card";
import { Input } from "@astrodx/ui/components/input";
import { Label } from "@astrodx/ui/components/label";
import { dehydrate, HydrationBoundary, useQuery } from "@tanstack/react-query";
import { type FormEvent, useCallback, useEffect, useId, useRef, useState } from "react";
import { Link, redirect, useSearchParams } from "react-router";

import { m } from "@/paraglide/messages.js";
import { localizeHref } from "@/paraglide/runtime.js";
import { NICKNAME_MAX, normalizeNickname } from "@/shared/nickname";
import { apiContext, queryClientContext } from "@/shared/router-context";
import { TURNSTILE_ACTIONS } from "@/shared/turnstile-actions";

import { PageTitle } from "../components/page-title";
import { EmailLoginForm, PasswordLoginForm, TotpLoginForm } from "../components/local-login-form";
import { QqCodeForm } from "../components/qq-code-form";
import { authClient } from "../lib/auth-client";
import { errorCodeOf, errorMessage } from "../lib/auth-errors";
import { getRenderApi } from "../lib/browser";
import { safeNextPath } from "../lib/next-path";
import { googleRedirects, signedInHref } from "../lib/require-user";
import { canonicalLink, localeAlternates, originFrom } from "../lib/seo";
import { useTurnstile } from "../lib/turnstile";
import { loginOptionsQuery } from "../queries/login-options";
import { meQuery } from "../queries/me";
import type { Route } from "./+types/login";

// 当前用户（me）取不到不算出错，和首页一样：429 限流、5xx 时页面照常显示成未登录，没进 dehydrate 的 me，
// 浏览器里的 useQuery 会在 hydrate 之后重试。登录方式取不到照旧抛错，页面显示 :lang? 布局的错误边界（页头照样在）。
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
  return { dehydratedState: dehydrate(queryClient) };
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
      <LoginContent />
    </HydrationBoundary>
  );
}

function LoginContent() {
  const { data: options, refetch: refreshOptions, isFetching: refreshingOptions, isRefetchError } = useQuery(loginOptionsQuery(getRenderApi()));
  // loader 已经取过当前用户并 dehydrate。已登录只会出现在"重新登录"（reauth=1）或登录出错回来（带 error）时，
  // 这时不显示"只用通行密钥注册"。
  const { data: me } = useQuery(meQuery(getRenderApi()));
  const [params] = useSearchParams();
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
  // 登录方式由服务端能力和当前账号状态决定。
  return (
    <main className="community-auth-page community-auth-layout">
      <div className="community-auth-intro space-y-5"><PageTitle description={reauth ? m.login_reauth_notice() : m.ui_auth_intro()}>{m.login_title()}</PageTitle>
        <div className="community-panel space-y-3"><h2 className="font-semibold">{m.ui_auth_account_title()}</h2><p className="text-sm leading-7 text-muted-foreground">{m.ui_auth_account_hint()}</p><p className="text-sm leading-7 text-muted-foreground">{m.ui_auth_return_hint()}</p><Link to={localizeHref("/privacy")} className="community-inline-action">{m.privacy_link()}</Link></div>
      </div>
      <div className="min-w-0 space-y-5">
      <nav className="community-content-nav" aria-label={m.ui_auth_navigation()}><a href="#login-social">{m.ui_auth_social()}</a><a href="#login-qq">{m.login_qq_heading()}</a><a href="#login-passkey">{m.login_passkey_heading()}</a>
        <a href="#login-password">{m.login_password_heading()}</a>
        {options.email?.available ? <a href="#login-email">{m.login_email_heading()}</a> : null}
        {options.totp?.available ? <a href="#login-totp">{m.login_totp_heading()}</a> : null}
      </nav>
      {callbackMessage ? <Alert variant="destructive">{callbackMessage}</Alert> : null}

      <MotionSurface as="card" id="login-social"><CardHeader><CardTitle asChild><h2>{m.ui_auth_social()}</h2></CardTitle><CardDescription>{m.ui_auth_social_hint()}</CardDescription></CardHeader><CardContent className={`grid gap-3 ${options.awmc?.available ? "sm:grid-cols-2" : ""}`}>
        <SocialSignIn next={next} reauth={reauth} />
        {options.awmc?.available ? <SocialSignIn next={next} reauth={reauth} provider="awmc" /> : null}
      </CardContent></MotionSurface>
      <MotionSurface as="card" id="login-qq">
        <CardHeader>
          <CardTitle asChild>
            <h2>{m.login_qq_heading()}</h2>
          </CardTitle>
          <CardDescription>
            {options.qq.available
              ? options.qq.botQq
                ? m.login_qq_add_bot({ bot: options.qq.botQq })
                : m.login_qq_console_hint()
              : m.login_qq_unavailable()}
          </CardDescription>
        </CardHeader>
        {options.qq.available ? (
          <CardContent>
            <QqCodeForm
              siteKey={options.turnstileSiteKey}
              intent="login"
              webauthnAutofill
              onVerified={goAfterQq}
            />
          </CardContent>
        ) : <CardContent className="space-y-2">
          <Button type="button" variant="outline" disabled={refreshingOptions} onClick={() => void refreshOptions()}>
            {refreshingOptions ? m.dash_refreshing() : m.login_qq_retry()}
          </Button>
          {isRefetchError ? <p role="status" className="text-sm text-muted-foreground">{m.login_qq_retry_failed()}</p> : null}
        </CardContent>}
      </MotionSurface>

      <MotionSurface as="card" id="login-password">
        <CardHeader><CardTitle asChild><h2>{m.login_password_heading()}</h2></CardTitle><CardDescription>{m.login_password_hint()}</CardDescription></CardHeader>
        <CardContent><PasswordLoginForm siteKey={options.turnstileSiteKey}
          onVerified={() => window.location.assign(signedInHref(next, "password", false))} /></CardContent>
      </MotionSurface>

      {options.email?.available ? <MotionSurface as="card" id="login-email">
        <CardHeader><CardTitle asChild><h2>{m.login_email_heading()}</h2></CardTitle><CardDescription>{m.login_email_hint()}</CardDescription></CardHeader>
        <CardContent><EmailLoginForm siteKey={options.turnstileSiteKey}
          onVerified={isNew => window.location.assign(signedInHref(next, "email", isNew))} /></CardContent>
      </MotionSurface> : null}
      {options.totp?.available ? <MotionSurface as="card" id="login-totp">
        <CardHeader><CardTitle asChild><h2>{m.login_totp_heading()}</h2></CardTitle><CardDescription>{m.login_totp_hint()}</CardDescription></CardHeader>
        <CardContent><TotpLoginForm siteKey={options.turnstileSiteKey}
          onVerified={() => window.location.assign(signedInHref(next, "totp", false))} /></CardContent>
      </MotionSurface> : null}

      <PasskeySection
        siteKey={options.turnstileSiteKey}
        signedIn={Boolean(me)}
        autofill={options.qq.available}
        onSignedIn={goAfterPasskey}
      />
      </div>
    </main>
  );
}

function SocialSignIn({ next, reauth, provider = "google" }: { next: string; reauth: boolean; provider?: "google" | "awmc" }) {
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

  return (
    <div className="min-w-0 space-y-3">
        <Button type="button" variant="outline" size="lg" className="min-h-11 w-full" disabled={pending} onClick={signIn}>
          {pending ? m.login_working() : provider === "awmc" ? m.login_awmc() : m.login_google()}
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
// 返回 rearm()：点按钮登录、通行密钥注册都会中止这个挂起的请求，它们没有成功结束（出错或用户取消）后调用它，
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
      // 用户取消、被按钮登录或注册中止时（errorMessage 返回 null）不提示；其余的和按钮登录一样提示。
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
  siteKey: string;
  /** 已登录（"重新登录"模式）：不显示"只用通行密钥注册"。 */
  signedIn: boolean;
  /** 页面上有带 webauthn 的 QQ 号输入框，可以挂起浏览器自动填充。 */
  autofill: boolean;
  onSignedIn(isNewUser: boolean): void;
};

function PasskeySection({ siteKey, signedIn, autofill, onSignedIn }: PasskeySectionProps) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // setError 是 useState 的 setter，引用不变：作为 onError 传进去不会让 effect 每次渲染都重新执行。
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
    <MotionSurface as="card" id="login-passkey">
      <CardHeader>
        <CardTitle asChild>
          <h2>{m.login_passkey_heading()}</h2>
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        <Button type="button" variant="outline" size="lg" className="w-full" disabled={pending} onClick={signIn}>
          {m.login_passkey_sign_in()}
        </Button>

        {signedIn ? null : (
          <PasskeySignUp
            siteKey={siteKey}
            pending={pending}
            setPending={setPending}
            setError={setError}
            onSignedIn={onSignedIn}
            rearm={rearm}
          />
        )}
        {error ? <Alert variant="destructive">{error}</Alert> : null}
      </CardContent>
    </MotionSurface>
  );
}

type PasskeySignUpProps = {
  siteKey: string;
  pending: boolean;
  setPending(pending: boolean): void;
  setError(message: string | null): void;
  onSignedIn(isNewUser: boolean): void;
  rearm(): void;
};

// 单独成一个组件，只在没登录时挂载：useTurnstile 只在挂载时渲染 widget，它要和放 widget 的容器一起出现。
function PasskeySignUp({ siteKey, pending, setPending, setError, onSignedIn, rearm }: PasskeySignUpProps) {
  const turnstile = useTurnstile(siteKey, TURNSTILE_ACTIONS.passkeySignUp);
  const [nickname, setNickname] = useState("");
  const nicknameId = useId();

  async function signUp(event: FormEvent) {
    event.preventDefault();
    if (pending) return;
    const name = normalizeNickname(nickname);
    if (!name) {
      setError(m.error_nickname_invalid());
      return;
    }
    if (!turnstile.token) {
      return;
    }
    setPending(true);
    setError(null);
    // context 原样交给服务端的 resolveUser（昵称和人机验证在浏览器创建凭据之前校验）；
    // createSession 让注册完直接登录，并让建号走事务。不传 name：它会变成系统密码管理器里显示的账号名。
    try {
      const res = await authClient.passkey.addPasskey({
        context: JSON.stringify({ nickname: name, turnstileToken: turnstile.token }), createSession: true,
      });
      if (res?.error) { setError(errorMessage(res.error)); rearm(); return; }
      onSignedIn(true);
    } catch (failure) { setError(errorMessage(failure)); rearm(); }
    finally { setPending(false); turnstile.reset(); }
  }

  return (
    <div className="space-y-3 border-t pt-4">
      <div className="space-y-1">
        <h3 className="font-medium">{m.login_passkey_signup_heading()}</h3>
        <p className="text-sm text-muted-foreground">{m.login_passkey_signup_hint()}</p>
      </div>
      <form onSubmit={signUp} className="space-y-3">
        <div className="space-y-2">
          <Label htmlFor={nicknameId}>{m.login_nickname()}</Label>
          <Input
            id={nicknameId}
            name="nickname"
            value={nickname}
            onChange={(event) => setNickname(event.target.value)}
            maxLength={NICKNAME_MAX}
            required
            autoComplete="nickname"
          />
        </div>
        <div ref={turnstile.ref} />
        {turnstile.failed ? <Alert variant="destructive">{m.login_turnstile_failed()}</Alert> : null}
        <Button type="submit" disabled={pending || !turnstile.token}>
          {pending ? m.login_working() : m.login_passkey_signup()}
        </Button>
      </form>
    </div>
  );
}
