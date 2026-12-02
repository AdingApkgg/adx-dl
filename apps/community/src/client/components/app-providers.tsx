import { FluentProvider } from "@fluentui/react-components";
import { Toaster } from "@/client/components/ui/sonner";
import { MotionBehaviourProvider } from "@fluentui/react-motion";
import { ThemeProvider } from "@astrodx/ui/theme";
import type { ReactNode } from "react";

import { htmlLang } from "@/shared/i18n/locale";
import { m } from "@/paraglide/messages.js";
import { getLocale } from "@/paraglide/runtime.js";
import { fluentTheme } from "../lib/fluent-theme";
import { useMotionEnabled } from "./motion-preference";
import { MotionPreferenceProvider } from "./motion-preference-provider";

// 主题、强调色和减少动画（spec 第 7.1 节），嵌套方式和 web 一样。设置存在 localStorage，键名和 web 相同。
// 全局提示（toast，spec 第 7.3 节）在这里挂一次，跟着 ThemeProvider 解析出的深浅色。
export function AppProviders({ children }: { children: ReactNode }) {
  return (
    <ThemeProvider>
      <MotionPreferenceProvider><FluentMotion>{children}</FluentMotion></MotionPreferenceProvider>
    </ThemeProvider>
  );
}

function FluentMotion({ children }: { children: ReactNode }) {
  const enabled = useMotionEnabled();
  return <FluentProvider lang={htmlLang(getLocale())} className="community-fluent-provider" theme={fluentTheme}>
    <MotionBehaviourProvider value={enabled ? "default" : "skip"}>
      {children}
      <Toaster containerAriaLabel={m.toast_region()} />
    </MotionBehaviourProvider>
  </FluentProvider>;
}
