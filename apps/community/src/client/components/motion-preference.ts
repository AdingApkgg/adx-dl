import { createContext, useContext, useSyncExternalStore } from "react";

// Keep the same values as the shared first-paint theme script.
export const MOTION_STORAGE_KEY = "adx-reduce-motion";
export const MOTION_MODES = ["system", "on", "off"] as const;
export type MotionMode = (typeof MOTION_MODES)[number];

export const MotionPreferenceContext = createContext({
  mode: "system" as MotionMode,
  ready: false,
  reduced: false,
  setMode: (_mode: MotionMode) => {},
});

export function useMotionPreference() {
  return useContext(MotionPreferenceContext);
}

const visibilityListeners = new Set<() => void>();
const notifyVisibility = () => { for (const notify of visibilityListeners) notify(); };
function subscribeVisibility(notify: () => void) {
  if (!visibilityListeners.size) document.addEventListener("visibilitychange", notifyVisibility);
  visibilityListeners.add(notify);
  return () => {
    visibilityListeners.delete(notify);
    if (!visibilityListeners.size) document.removeEventListener("visibilitychange", notifyVisibility);
  };
}
const visible = () => document.visibilityState === "visible";
const serverFalse = () => false;

/** Wait for hydration and settle animations when the tab leaves the foreground. */
export function useMotionEnabled() {
  const { ready, reduced } = useMotionPreference();
  const foreground = useSyncExternalStore(subscribeVisibility, visible, serverFalse);
  return ready && foreground && !reduced;
}
