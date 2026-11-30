import { type RefObject, useCallback, useEffect, useRef, useState } from "react";

import { getLocale } from "@/paraglide/runtime.js";
import type { TurnstileAction } from "@/shared/turnstile-actions";

type TurnstileRenderOptions = {
  sitekey: string;
  /** 这次的用途，服务端核对 siteverify 带回的 action（src/shared/turnstile-actions.ts）。 */
  action: TurnstileAction;
  language?: string;
  size: "normal" | "compact";
  callback: (token: string) => void;
  "expired-callback": () => void;
  "error-callback": () => void;
};

type TurnstileApi = {
  render(container: HTMLElement, options: TurnstileRenderOptions): string;
  reset(widgetId: string): void;
  remove(widgetId: string): void;
};

declare global {
  interface Window {
    turnstile?: TurnstileApi;
  }
}

const SCRIPT_URL = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
const LANGUAGES = { zh: "zh-cn", en: "en", ja: "ja" } as const;

let loading: Promise<TurnstileApi> | undefined;

// 按需加载 Turnstile 的脚本，整个页面只加载一次。CSP 的 script-src 已经放行
// challenges.cloudflare.com（1a），动态插入的外部脚本不需要 nonce。
function loadTurnstile(): Promise<TurnstileApi> {
  loading ??= new Promise((resolve, reject) => {
    if (window.turnstile) {
      resolve(window.turnstile);
      return;
    }
    const script = document.createElement("script");
    script.src = SCRIPT_URL;
    script.async = true;
    script.onload = () => (window.turnstile ? resolve(window.turnstile) : reject(new Error("turnstile is missing")));
    script.onerror = () => {
      loading = undefined;
      reject(new Error("turnstile failed to load"));
    };
    document.head.appendChild(script);
  });
  return loading;
}

export type Turnstile = {
  /** 渲染 widget 的容器，放在表单里：<div ref={turnstile.ref} /> */
  ref: RefObject<HTMLDivElement | null>;
  /** 拿到的令牌；还没通过或已过期时是 null。令牌只能用一次，提交后要 reset()。 */
  token: string | null;
  reset(): void;
  /** 脚本加载失败、widget 渲染失败，或者 widget 自己报了错（它会自动重试，重试成功后又变回 false）。 */
  failed: boolean;
};

export function useTurnstile(siteKey: string, action: TurnstileAction): Turnstile {
  const ref = useRef<HTMLDivElement | null>(null);
  const widgetId = useRef<string | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    let observer: ResizeObserver | undefined;
    loadTurnstile().then(
      (api) => {
        const container = ref.current;
        if (cancelled || !container) return;
        let size: TurnstileRenderOptions["size"] | undefined;
        let generation = 0;
        function render() {
          if (!container || cancelled) return;
          // Turnstile 的标准组件宽 300px。窄屏卡片内部用 150px 的紧凑版。
          const nextSize = container.clientWidth < 300 ? "compact" : "normal";
          if (size === nextSize) return;
          size = nextSize;
          const current = ++generation;
          if (widgetId.current) api.remove(widgetId.current);
          widgetId.current = null;
          setToken(null);
          setFailed(false);
          try {
            widgetId.current = api.render(container, {
              sitekey: siteKey,
              action,
              language: LANGUAGES[getLocale()],
              size,
              callback: (value) => {
                if (cancelled || current !== generation) return;
                setToken(value);
                setFailed(false);
              },
              "expired-callback": () => {
                if (!cancelled && current === generation) setToken(null);
              },
              "error-callback": () => {
                if (cancelled || current !== generation) return;
                setToken(null);
                setFailed(true);
              },
            });
          } catch {
            setFailed(true);
          }
        }
        render();
        if (typeof ResizeObserver !== "undefined") {
          observer = new ResizeObserver(render);
          observer.observe(container);
        }
      },
      () => {
        if (!cancelled) {
          setFailed(true);
        }
      }
    );
    return () => {
      cancelled = true;
      observer?.disconnect();
      if (widgetId.current) {
        window.turnstile?.remove(widgetId.current);
        widgetId.current = null;
      }
    };
  }, [siteKey, action]);

  const reset = useCallback(() => {
    setToken(null);
    if (widgetId.current) {
      window.turnstile?.reset(widgetId.current);
    }
  }, []);

  return { ref, token, reset, failed };
}
