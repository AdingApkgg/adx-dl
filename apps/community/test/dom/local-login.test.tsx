import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, test, vi } from "vitest";

import { EmailLoginForm, PasswordLoginForm, PasswordSettingsForm, TotpEnrollment, TotpLoginForm } from "@/client/components/local-login-form";
import { m } from "@/paraglide/messages.js";

const api = vi.hoisted(() => ({
  emailLogin: { sendCode: vi.fn(), verify: vi.fn() },
  passwordLogin: { signIn: vi.fn(), bind: vi.fn(), changePassword: vi.fn() },
  totpLogin: { verify: vi.fn(), beginEnrollment: vi.fn(), confirmEnrollment: vi.fn() },
}));

vi.mock("@/client/lib/auth-client", () => ({ authClient: api }));
vi.mock("@/client/lib/turnstile", () => ({ useTurnstile: () => ({ token: "captcha", ref: () => {}, reset: () => {} }) }));

beforeEach(() => vi.resetAllMocks());

test("email binds the code to the submitted address and preserves leading zeroes", async () => {
  api.emailLogin.sendCode.mockResolvedValue({ data: { sent: true }, error: null });
  api.emailLogin.verify.mockResolvedValue({ data: { isNewUser: true }, error: null });
  const submit = vi.fn();
  render(<EmailLoginForm siteKey="fixture" onVerified={submit} />);
  const person = userEvent.setup();
  await person.type(screen.getByLabelText(m.login_email_address()), "user@example.test");
  await person.click(screen.getByRole("button", { name: m.login_email_send() }));
  await person.type(await screen.findByLabelText(m.login_local_code()), "012345");
  await person.click(screen.getByRole("button", { name: m.login_local_verify() }));
  expect(api.emailLogin.sendCode).toHaveBeenCalledWith(expect.objectContaining({
    email: "user@example.test", intent: "login", turnstileToken: "captcha",
  }));
  expect(api.emailLogin.verify).toHaveBeenCalledWith({ email: "user@example.test", intent: "login", code: "012345" });
  expect(submit).toHaveBeenCalledWith(true);
});

test("TOTP sign-in submits the community number and the six-digit authenticator code", async () => {
  api.totpLogin.verify.mockResolvedValue({ data: { isNewUser: false }, error: null });
  const submit = vi.fn();
  render(<TotpLoginForm siteKey="fixture" onVerified={submit} />);
  const person = userEvent.setup();
  await person.type(screen.getByLabelText(m.login_totp_identifier()), "12");
  await person.type(screen.getByLabelText(m.login_local_code()), "002345");
  await person.click(screen.getByRole("button", { name: m.login_local_verify() }));
  expect(api.totpLogin.verify).toHaveBeenCalledWith({ publicId: "12", code: "002345", turnstileToken: "captcha" });
  expect(submit).toHaveBeenCalledOnce();
});

test("authenticator enrollment removes the setup key from the page after confirmation", async () => {
  api.totpLogin.beginEnrollment.mockResolvedValue({
    data: { setupKey: "SETUPKEY", uri: "otpauth://totp/iNote:12?secret=SETUPKEY&issuer=iNote" }, error: null,
  });
  api.totpLogin.confirmEnrollment.mockResolvedValue({ data: { enabled: true }, error: null });
  const enabled = vi.fn();
  render(<TotpEnrollment reauthHref="/login?reauth=1" onEnabled={enabled} />);
  const person = userEvent.setup();
  await person.click(screen.getByRole("button", { name: m.settings_totp_generate() }));
  expect((await screen.findByLabelText(m.settings_totp_setup_key()) as HTMLInputElement).value).toBe("SETUPKEY");
  const qr = screen.getByRole("img", { name: m.settings_totp_qr() });
  expect(qr.querySelectorAll("path").length).toBeGreaterThan(0);
  await person.type(screen.getByLabelText(m.login_local_code()), "012345");
  await person.click(screen.getByRole("button", { name: m.settings_totp_enable() }));
  expect(api.totpLogin.confirmEnrollment).toHaveBeenCalledWith({ code: "012345" });
  expect(screen.queryByLabelText(m.settings_totp_setup_key())).toBeNull();
  expect(screen.queryByRole("img", { name: m.settings_totp_qr() })).toBeNull();
  expect(enabled).toHaveBeenCalledOnce();
});

test("password login submits the exact password and supports password-manager autofill", async () => {
  api.passwordLogin.signIn.mockResolvedValue({ data: { isNewUser: false }, error: null });
  const verified = vi.fn();
  render(<PasswordLoginForm siteKey="fixture" onVerified={verified} />);
  const person = userEvent.setup();
  const username = screen.getByLabelText(m.login_password_username());
  const password = screen.getByLabelText(m.login_password_label());
  expect(username.getAttribute("autocomplete")).toBe("username");
  expect(password.getAttribute("autocomplete")).toBe("current-password");
  await person.type(username, "example.user");
  await person.type(password, "test-only password ");
  await person.click(screen.getByRole("button", { name: m.login_password_submit() }));
  expect(api.passwordLogin.signIn).toHaveBeenCalledWith({
    username: "example.user", password: "test-only password ", turnstileToken: "captcha",
  });
  expect(verified).toHaveBeenCalledOnce();
});

test("password setup requires matching confirmation and clears the password once saved", async () => {
  api.passwordLogin.bind.mockResolvedValue({ data: { saved: true }, error: null });
  const saved = vi.fn();
  render(<PasswordSettingsForm reauthHref="/login?reauth=1" onSaved={saved} />);
  const person = userEvent.setup();
  const password = screen.getByLabelText(m.login_password_new());
  const confirmation = screen.getByLabelText(m.login_password_confirm());
  await person.type(screen.getByLabelText(m.login_password_username()), "example.user");
  await person.type(password, "test-only password ");
  await person.type(confirmation, "test-only password");
  const button = screen.getByRole("button", { name: m.settings_password_bind() });
  await person.click(button);
  expect(api.passwordLogin.bind).not.toHaveBeenCalled();
  expect(screen.getByRole("alert").textContent).toContain(m.error_password_mismatch());
  await person.type(confirmation, " ");
  await person.click(button);
  expect(api.passwordLogin.bind).toHaveBeenCalledWith({ username: "example.user", password: "test-only password " });
  expect((password as HTMLInputElement).value).toBe("");
  expect(saved).toHaveBeenCalledOnce();
});
