import { getAuthenticatorName, passkey } from "@better-auth/passkey";
import { APIError } from "better-auth";

import { ACCOUNT_ERROR_CODES } from "./account-rules";

export type PasskeyDeps = {
  publicOrigin: string;
  /** 浏览器创建通行密钥时的对话框里显示的站名。 */
  rpName: string;
};

export function passkeyPlugin(deps: PasskeyDeps) {
  return passkey({
    // rpID 上线后不能改：改了所有人已有的通行密钥都会失效。本机是 localhost（不能用 127.0.0.1 访问）。
    rpID: new URL(deps.publicOrigin).hostname,
    rpName: deps.rpName,
    origin: deps.publicOrigin,
    // 没有用户名，登录靠"可被发现的凭据"，所以 residentKey 必须是 required。
    authenticatorSelection: { residentKey: "required", userVerification: "preferred" },
    registration: {
      // 保留插件把挑战绑定到具体会话的行为；accountRules 要求两个注册端点都有会话，发起时还要刚登录。
      requireSession: false,
      afterVerification: async ({ ctx, user, verification }) => {
        if (ctx.context.session?.user.id !== user.id) {
          throw APIError.from("UNAUTHORIZED", ACCOUNT_ERROR_CODES.REAUTH_REQUIRED);
        }
        return { name: getAuthenticatorName(verification.registrationInfo?.aaguid) };
      },
    },
    authentication: {
      afterVerification: async ({ ctx, clientData }) => {
        // 这里抛错会让登录失败，所以只记日志。
        try {
          await ctx.context.adapter.update({
            model: "passkey",
            where: [{ field: "credentialID", value: clientData.id }],
            update: { lastUsedAt: new Date() },
          });
        } catch (error) {
          ctx.context.logger.error("passkey_last_used_update_failed", error);
        }
      },
    },
  });
}
