import { useEffect, useRef } from "react";
import { useLocation } from "react-router";

export function useSearchFocus(enabled = true) {
  const input = useRef<HTMLInputElement>(null);
  const location = useLocation();
  useEffect(() => {
    if (enabled && new URLSearchParams(location.search).get("focus") === "search") {
      input.current?.focus({ preventScroll: true });
    }
  }, [enabled, location.key, location.search]);
  return input;
}
