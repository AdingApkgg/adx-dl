import { useEffect, useLayoutEffect, useRef } from "react";
import { useLocation, useMatches, useNavigation } from "react-router";

const measureName = "community.navigation";
const clickLifetimeMs = 10_000;
const sampleLimit = 100;

type Destination = { pathname: string; search: string };
const destination = ({ pathname, search }: Destination) => pathname + search;

export function useNavigationTiming() {
  const location = useLocation();
  const target = useNavigation().location;
  const route = useMatches().at(-1)?.id;
  const current = destination(location);
  const click = useRef<{ destination: string; start: number } | null>(null);
  const pending = useRef<{ key: string; start: number } | null>(null);
  const committed = useRef(location);

  useEffect(() => {
    function onClick(event: MouseEvent) {
      if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey
        || !(event.target instanceof Element)) return;
      const anchor = event.target.closest<HTMLAnchorElement>("a[href]");
      if (!anchor || anchor.hasAttribute("download") || (anchor.target && anchor.target !== "_self")) return;
      const url = new URL(anchor.href);
      if (url.origin !== window.location.origin || destination(url) === current) return;
      click.current = { destination: destination(url), start: performance.now() };
    }
    document.addEventListener("click", onClick, true);
    return () => document.removeEventListener("click", onClick, true);
  }, [current]);

  useLayoutEffect(() => {
    const now = performance.now();
    const latest = click.current;
    const clickedAt = (path: string) => latest?.destination === path && now - latest.start <= clickLifetimeMs
      ? latest.start : undefined;

    if (target && pending.current?.key !== target.key) {
      pending.current = { key: target.key, start: clickedAt(destination(target)) ?? now };
    }

    if (committed.current.key !== location.key && destination(committed.current) !== current) {
      const pathStart = clickedAt(current);
      const start = pending.current?.key === location.key ? pending.current.start : pathStart;
      if (start !== undefined && route) {
        if (performance.getEntriesByName(measureName).length >= sampleLimit) performance.clearMeasures(measureName);
        performance.measure(measureName, { start, end: now, detail: { route, trigger: pathStart === undefined ? "router" : "link" } });
      }
      click.current = null;
    }
    committed.current = location;
    if (!target) pending.current = null;
  }, [current, location, route, target]);
}
