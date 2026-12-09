import { PUBLIC_B2_DOWNLOAD_ORIGIN } from "@/shared/downloads";
import { NONCE, secureHeaders } from "hono/secure-headers";

const TURNSTILE = "https://challenges.cloudflare.com";

// Turnstile 执行脚本和 iframe，公开 B2 谱包只通过 fetch 读取。
// 统计脚本走本站的 /_s/。style-src 带 'unsafe-inline' 是因为 React 渲染出的
// style 属性也受它约束。
const contentSecurityPolicy = {
  defaultSrc: ["'self'"],
  scriptSrc: ["'self'", NONCE, TURNSTILE],
  frameSrc: [TURNSTILE],
  styleSrc: ["'self'", "'unsafe-inline'"],
  imgSrc: ["'self'", "data:", "blob:", PUBLIC_B2_DOWNLOAD_ORIGIN],
  mediaSrc: ["'self'", "blob:", PUBLIC_B2_DOWNLOAD_ORIGIN],
  connectSrc: ["'self'", PUBLIC_B2_DOWNLOAD_ORIGIN],
  objectSrc: ["'none'"],
  baseUri: ["'self'"],
  formAction: ["'self'"],
  frameAncestors: ["'none'"],
};

export function securityHeaders({ isProduction, chartUploadOrigin, chatOrigin }: {
  isProduction: boolean;
  chartUploadOrigin?: string;
  chatOrigin?: string;
}) {
  const connectSrc = [...contentSecurityPolicy.connectSrc];
  if (chartUploadOrigin && /^https:\/\/s3\.[a-z\d-]+\.backblazeb2\.com$/u.test(chartUploadOrigin)) {
    connectSrc.push(chartUploadOrigin);
  }
  if (chatOrigin) {
    const origin = new URL(chatOrigin);
    const scheme = origin.protocol === "https:" ? "wss" : "ws";
    connectSrc.push(`${scheme}://${origin.host}`);
  }
  const policy = { ...contentSecurityPolicy, connectSrc };
  return secureHeaders({
    // 开发环境 Vite 会注入不带 nonce 的脚本，只报告不拦截。
    ...(isProduction
      ? { contentSecurityPolicy: policy }
      : { contentSecurityPolicyReportOnly: policy }),
    referrerPolicy: "strict-origin-when-cross-origin",
    xFrameOptions: "DENY",
    // HSTS 在 Cloudflare 上开（spec 第 12.2 节）。
    strictTransportSecurity: false,
    // 不列出 publickey-credentials-*，让它们保持默认的 self，通行密钥才能用。
    permissionsPolicy: {
      camera: false,
      microphone: false,
      // React Router 切页沿用当前 Document 的策略。站内导航进入个人设置也要能请求定位。
      geolocation: ["self"],
      payment: false,
      usb: false,
      bluetooth: false,
      // 打歌页可由站内导航进入；只允许同源，打开手台仍须用户主动选串口。
      serial: ["self"],
      gamepad: ["self"],
      hid: false,
      midi: false,
    },
  });
}
