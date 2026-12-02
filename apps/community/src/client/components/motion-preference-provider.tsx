import { type ReactNode, useCallback, useEffect, useState, useSyncExternalStore } from "react";

import { type MotionMode, MOTION_STORAGE_KEY, MotionPreferenceContext } from "./motion-preference";

const reducedMotionQuery = "(prefers-reduced-motion: reduce)";

function subscribeToOsPreference(onChange: () => void) {
  const media = window.matchMedia?.(reducedMotionQuery);
  media?.addEventListener("change", onChange);
  return () => media?.removeEventListener("change", onChange);
}

const getOsPreference = () => window.matchMedia?.(reducedMotionQuery).matches ?? false;
const getServerPreference = () => false;

function readMotionMode(): MotionMode {
  try {
    const stored = window.localStorage.getItem(MOTION_STORAGE_KEY);
    // Older builds saved 1 for reduced motion and 0 for the system default.
    if (stored === "off" || stored === "1") return "off";
    if (stored === "on") return "on";
  } catch {
    // If storage is unavailable, follow the system.
  }
  return "system";
}

export function MotionPreferenceProvider({ children }: { children: ReactNode }) {
  const [preference, setPreference] = useState<MotionMode | null>(null);
  const osReduced = useSyncExternalStore(subscribeToOsPreference, getOsPreference, getServerPreference);
  const ready = preference !== null;
  const mode = preference ?? "system";
  const reduced = mode === "off" || (mode === "system" && osReduced);

  useEffect(() => { setPreference(readMotionMode()); }, []);

  useEffect(() => {
    if (!ready) return;
    document.documentElement.dataset.motion = mode;
    document.documentElement.toggleAttribute("data-reduced-motion", reduced);
  }, [mode, ready, reduced]);

  const setMode = useCallback((value: MotionMode) => {
    setPreference(value);
    try {
      window.localStorage.setItem(MOTION_STORAGE_KEY, value);
    } catch {
      // The preference still applies for this session.
    }
  }, []);

  return <MotionPreferenceContext.Provider value={{ mode, ready, reduced, setMode }}>
    {children}
  </MotionPreferenceContext.Provider>;
}
