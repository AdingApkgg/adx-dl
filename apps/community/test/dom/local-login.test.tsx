import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, test, vi } from "vitest";

import { EmailLoginForm, TotpEnrollment, TotpLoginForm } from "@/client/components/local-login-form";
import { m } from "@/paraglide/messages.js";

const api = vi.hoisted(() => ({
  emailLogin: { sendCode: vi.fn(), verify: vi.fn() },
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
    data: { setupKey: "SETUPKEY", uri: "otpauth://totp/INOTE:12?secret=SETUPKEY" }, error: null,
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
