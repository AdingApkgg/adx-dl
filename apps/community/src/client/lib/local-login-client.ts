import type { BetterAuthClientPlugin } from "better-auth/client";
import type { LocalLoginPlugin } from "@/server/auth/auth-type";

export const localLoginClient = () => ({
  id: "local-login",
  pathMethods: { "/totp-login/begin-enrollment": "POST" },
  $InferServerPlugin: {} as LocalLoginPlugin,
  atomListeners: [{
    matcher: path => path === "/email-login/verify" || path === "/totp-login/verify" || path === "/password-login/sign-in",
    signal: "$sessionSignal",
  }],
}) satisfies BetterAuthClientPlugin;
