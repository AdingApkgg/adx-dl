import { ThemeProvider, useTheme } from "@astrodx/ui/theme";
import { KumoLocaleProvider } from "@cloudflare/kumo";
import { type ReactNode, useEffect } from "react";
import { Toaster } from "@/client/components/ui/sonner";
import { m } from "@/paraglide/messages.js";
import { MotionPreferenceProvider } from "./motion-preference-provider";

// Keep the shared persisted preferences; Kumo's semantic colors also need data-mode.
export function AppProviders({ children }: { children: ReactNode }) {
  return <ThemeProvider><KumoTheme>
    <MotionPreferenceProvider>{children}<Toaster containerAriaLabel={m.toast_region()} /></MotionPreferenceProvider>
  </KumoTheme></ThemeProvider>;
}

function KumoTheme({ children }: { children: ReactNode }) {
  const { resolvedTheme } = useTheme();
  useEffect(() => {
    document.documentElement.dataset.theme = "kumo";
    document.documentElement.dataset.mode = resolvedTheme;
  }, [resolvedTheme]);
  // Portals inherit the same document-level tokens as the page.
  return <KumoLocaleProvider><div className="community-kumo-provider">{children}</div></KumoLocaleProvider>;
}
