import { Alert } from "@/client/components/ui/alert";
import { Button } from "@/client/components/ui/button";
import { Input } from "@/client/components/ui/input";
import { Label } from "@/client/components/ui/label";
import { QRCodeSVG } from "qrcode.react";
import { type FormEvent, useId, useState } from "react";

import { m } from "@/paraglide/messages.js";
import { getLocale } from "@/paraglide/runtime.js";
import { TURNSTILE_ACTIONS } from "@/shared/turnstile-actions";
import { authClient } from "../lib/auth-client";
import { errorMessage } from "../lib/auth-errors";
import { useTurnstile } from "../lib/turnstile";
import { textLinkClass } from "./page-title";
import { isReauthError } from "./qq-code-form";

function CodeInput() {
  const id = useId();
  return <div className="space-y-2">
    <Label id={`${id}-label`} htmlFor={id}>{m.login_local_code()}</Label>
    <Input id={id} aria-labelledby={`${id}-label`} name="code" required inputMode="numeric" pattern="[0-9]{6}" maxLength={6} autoComplete="one-time-code" />
  </div>;
}

function formField(event: FormEvent<HTMLFormElement>, field: string) {
  return String(new FormData(event.currentTarget).get(field) ?? "").trim();
}

function LocalLoginError({ error, reauthHref }: { error: unknown; reauthHref?: string }) {
  const message = error ? errorMessage(error) : null;
  return message ? <Alert role="alert" variant="destructive">
    {message} {reauthHref && isReauthError(error) ? <a className={textLinkClass} href={reauthHref}>{m.settings_reauth()}</a> : null}
  </Alert> : null;
}

export function EmailLoginForm({ siteKey, intent = "login", reauthHref, onVerified }: {
  siteKey: string;
  intent?: "login" | "link";
  reauthHref?: string;
  onVerified(isNewUser: boolean): void;
}) {
  const emailId = useId();
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const turnstile = useTurnstile(siteKey, TURNSTILE_ACTIONS.emailSendCode);

  async function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending || !turnstile.token) return;
    const email = formField(event, "email");
    setPending(true);
    setError(null);
    try {
      const result = await authClient.emailLogin.sendCode({ email, intent, turnstileToken: turnstile.token, locale: getLocale() });
      if (result.error) setError(result.error);
      else setSentTo(email);
    } catch (error) {
      setError(error);
    } finally {
      setPending(false);
      turnstile.reset();
    }
  }

  async function verify(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending || !sentTo) return;
    const code = formField(event, "code");
    setPending(true);
    setError(null);
    try {
      const result = await authClient.emailLogin.verify({ email: sentTo, code, intent });
      if (result.error) setError(result.error);
      else onVerified(result.data.isNewUser);
    } catch (error) {
      setError(error);
    } finally {
      setPending(false);
    }
  }

  return <div className="space-y-4">
    <form onSubmit={send} className="space-y-3">
      <div className="space-y-2">
        <Label id={`${emailId}-label`} htmlFor={emailId}>{m.login_email_address()}</Label>
        <Input id={emailId} aria-labelledby={`${emailId}-label`} name="email" type="email" autoComplete="email" required maxLength={254}
          onChange={() => setSentTo(null)} disabled={pending} />
      </div>
      <div ref={turnstile.ref} />
      {turnstile.failed ? <Alert variant="destructive">{m.login_turnstile_failed()}</Alert> : null}
      <Button type="submit" variant={sentTo ? "secondary" : "default"} disabled={pending || !turnstile.token}>{m.login_email_send()}</Button>
    </form>
    {sentTo ? <form onSubmit={verify} className="space-y-3">
      <p role="status" className="text-base text-muted-foreground">{m.login_email_sent()}</p>
      <CodeInput />
      <Button type="submit" disabled={pending}>{pending ? m.login_working() : m.login_local_verify()}</Button>
    </form> : null}
    <LocalLoginError error={error} reauthHref={reauthHref} />
  </div>;
}

export function TotpLoginForm({ siteKey, onVerified }: { siteKey: string; onVerified(): void }) {
  const identifierId = useId();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const turnstile = useTurnstile(siteKey, TURNSTILE_ACTIONS.totpLogin);

  async function signIn(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending || !turnstile.token) return;
    const publicId = formField(event, "publicId");
    const code = formField(event, "code");
    setPending(true);
    setError(null);
    try {
      const result = await authClient.totpLogin.verify({ publicId, code, turnstileToken: turnstile.token });
      if (result.error) setError(result.error);
      else onVerified();
    } catch (error) {
      setError(error);
    } finally {
      setPending(false);
      turnstile.reset();
    }
  }

  return <form className="community-login-form" onSubmit={signIn}>
    <div className="community-login-fields">
      <div className="space-y-2">
        <Label id={`${identifierId}-label`} htmlFor={identifierId}>{m.login_totp_identifier()}</Label>
        <Input id={identifierId} aria-labelledby={`${identifierId}-label`} name="publicId" required inputMode="numeric" autoComplete="username" pattern="[1-9][0-9]{0,18}" maxLength={19} />
      </div>
      <CodeInput />
    </div>
    {turnstile.failed ? <Alert variant="destructive">{m.login_turnstile_failed()}</Alert> : null}
    <div className="community-login-verification">
      <div ref={turnstile.ref} />
      <Button type="submit" disabled={pending || !turnstile.token}>{pending ? m.login_working() : m.login_local_verify()}</Button>
    </div>
    <LocalLoginError error={error} />
  </form>;
}

function UsernameInput({ hint }: { hint?: string }) {
  const id = useId();
  return <div className="space-y-2">
    <Label id={`${id}-label`} htmlFor={id}>{m.login_password_username()}</Label>
    <Input id={id} aria-labelledby={`${id}-label`} name="username" required autoComplete="username" autoCapitalize="none" spellCheck={false}
      aria-describedby={hint ? `${id}-help` : undefined}
      minLength={3} maxLength={32} pattern="[A-Za-z0-9][A-Za-z0-9._\-]{2,31}" />
    {hint ? <p id={`${id}-help`} className="text-base text-muted-foreground">{hint}</p> : null}
  </div>;
}

function PasswordInput({ label, name = "password", newPassword = false, hint, error }: {
  label: string; name?: string; newPassword?: boolean; hint?: string; error?: string;
}) {
  const id = useId();
  return <div className="space-y-2">
    <Label id={`${id}-label`} htmlFor={id}>{label}</Label>
    <Input id={id} aria-labelledby={`${id}-label`} name={name} type="password" required minLength={newPassword ? 15 : undefined} maxLength={128}
      aria-describedby={error ? `${id}-error` : hint ? `${id}-help` : undefined} aria-invalid={error ? true : undefined}
      autoComplete={newPassword ? "new-password" : "current-password"} />
    {hint ? <p id={`${id}-help`} className="text-base text-muted-foreground">{hint}</p> : null}
    {error ? <p id={`${id}-error`} role="alert" className="text-base text-destructive">{error}</p> : null}
  </div>;
}

export function PasswordLoginForm({ siteKey, onVerified }: { siteKey: string; onVerified(): void }) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const turnstile = useTurnstile(siteKey, TURNSTILE_ACTIONS.passwordLogin);

  async function signIn(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending || !turnstile.token) return;
    const form = new FormData(event.currentTarget);
    setPending(true);
    setError(null);
    try {
      const result = await authClient.passwordLogin.signIn({
        username: String(form.get("username") ?? ""),
        password: String(form.get("password") ?? ""),
        turnstileToken: turnstile.token,
      });
      if (result.error) setError(result.error);
      else onVerified();
    } catch (error) {
      setError(error);
    } finally {
      setPending(false);
      turnstile.reset();
    }
  }

  return <form className="community-login-form" onSubmit={signIn}>
    <div className="community-login-fields">
      <UsernameInput />
      <PasswordInput label={m.login_password_label()} />
    </div>
    {turnstile.failed ? <Alert variant="destructive">{m.login_turnstile_failed()}</Alert> : null}
    <div className="community-login-verification">
      <div ref={turnstile.ref} />
      <Button type="submit" disabled={pending || !turnstile.token}>{pending ? m.login_working() : m.login_password_submit()}</Button>
    </div>
    <LocalLoginError error={error} />
  </form>;
}

export function PasswordSettingsForm({ username, reauthHref, onSaved }: {
  username?: string; reauthHref: string; onSaved(): void;
}) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<unknown>(null);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const form = event.currentTarget;
    const fields = new FormData(form);
    const password = String(fields.get("password") ?? "");
    if (password !== fields.get("confirmation")) {
      setError("PASSWORD_CONFIRMATION_MISMATCH");
      return;
    }
    setPending(true);
    setError(null);
    try {
      const result = username
        ? await authClient.passwordLogin.changePassword({ password })
        : await authClient.passwordLogin.bind({ username: String(fields.get("username") ?? ""), password });
      if (result.error) setError(result.error);
      else {
        form.reset();
        onSaved();
      }
    } catch (error) {
      setError(error);
    } finally {
      setPending(false);
    }
  }

  return <form className="space-y-3" onSubmit={save}>
    {username
      ? <input type="hidden" name="username" autoComplete="username" value={username} />
      : <UsernameInput hint={m.settings_password_username_hint()} />}
    <PasswordInput label={m.login_password_new()} newPassword hint={m.settings_password_requirements()} />
    <PasswordInput label={m.login_password_confirm()} name="confirmation" newPassword
      error={error === "PASSWORD_CONFIRMATION_MISMATCH" ? m.error_password_mismatch() : undefined} />
    {username ? <p className="text-base text-muted-foreground">{m.settings_password_sessions_hint()}</p> : null}
    <Button type="submit" disabled={pending}>{pending ? m.login_working() : username ? m.settings_password_change() : m.settings_password_bind()}</Button>
    <LocalLoginError error={error === "PASSWORD_CONFIRMATION_MISMATCH" ? null : error} reauthHref={reauthHref} />
  </form>;
}

export function TotpEnrollment({ reauthHref, onEnabled }: { reauthHref: string; onEnabled(): void }) {
  const [setup, setSetup] = useState<{ setupKey: string; uri: string } | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const setupId = useId();

  async function begin() {
    if (pending) return;
    setPending(true);
    setError(null);
    try {
      const result = await authClient.totpLogin.beginEnrollment();
      if (result.error) setError(result.error);
      else setSetup(result.data);
    } catch (error) {
      setError(error);
    } finally {
      setPending(false);
    }
  }

  async function confirm(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const code = formField(event, "code");
    setPending(true);
    setError(null);
    try {
      const result = await authClient.totpLogin.confirmEnrollment({ code });
      if (result.error) setError(result.error);
      else {
        setSetup(null);
        onEnabled();
      }
    } catch (error) {
      setError(error);
    } finally {
      setPending(false);
    }
  }

  return <div className="space-y-3">
    {setup ? <form onSubmit={confirm} className="space-y-3">
      <p className="text-base text-muted-foreground">{m.settings_totp_setup_hint()}</p>
      <QRCodeSVG value={setup.uri} title={m.settings_totp_qr()} size={208} marginSize={4} level="M"
        bgColor="#ffffff" fgColor="#000000" className="block h-auto max-w-full rounded-md" />
      <div className="space-y-2">
        <Label id={`${setupId}-label`} htmlFor={setupId}>{m.settings_totp_setup_key()}</Label>
        <Input id={setupId} aria-labelledby={`${setupId}-label`} value={setup.setupKey} readOnly autoComplete="off" spellCheck={false} className="font-mono"
          onFocus={event => event.currentTarget.select()} />
        <a href={setup.uri} className="community-inline-action">{m.settings_totp_open_app()}</a>
      </div>
      <CodeInput />
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={pending}>{m.settings_totp_enable()}</Button>
        <Button type="button" variant="ghost" disabled={pending} onClick={() => { setSetup(null); setError(null); }}>{m.settings_totp_cancel()}</Button>
      </div>
    </form> : <Button type="button" variant="secondary" disabled={pending} onClick={() => void begin()}>{m.settings_totp_generate()}</Button>}
    <LocalLoginError error={error} reauthHref={reauthHref} />
  </div>;
}
