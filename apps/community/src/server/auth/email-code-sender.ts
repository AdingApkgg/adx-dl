import type { EmailCodeSender } from "./local-login";

const copy = {
  zh: { subject: "INOTE 登录验证码", text: (code: string) => `你的 INOTE 验证码是 ${code}，5 分钟内有效。请勿把验证码告诉他人。` },
  en: { subject: "Your INOTE verification code", text: (code: string) => `Your INOTE code is ${code}. It expires in 5 minutes. Do not share it.` },
  ja: { subject: "INOTE の認証コード", text: (code: string) => `INOTE の認証コードは ${code} です。有効期限は5分です。他の人には教えないでください。` },
};

export function createEmailCodeSender(config: { apiKey: string; from: string }): EmailCodeSender {
  return async (email, code, locale) => {
    const response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      redirect: "error",
      headers: { Authorization: `Bearer ${config.apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({ from: config.from, to: [email], subject: copy[locale].subject, text: copy[locale].text(code) }),
      signal: AbortSignal.timeout(8000),
    });
    await response.body?.cancel();
    if (!response.ok) throw new Error("EMAIL_LOGIN_DELIVERY_FAILED");
  };
}
