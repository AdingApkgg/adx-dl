import type { DifficultyTone } from "./catalog-shared";
import { getDeploymentLocale, resolveSiteUrl } from "./site-url";

const website = process.env.NEXT_PUBLIC_UMAMI_ID;
const container = process.env.NEXT_PUBLIC_GTM_ID;
const gtm = container && /^GTM-[A-Z0-9]+$/.test(container) ? container : null;
const endpoint = "https://umami.saop.cc";
const locale = getDeploymentLocale();
export const preferenceKey = `inote-analytics-v1-${[website,gtm].filter(Boolean).join("-")}`;
export function enabled(origin: string) {
  return Boolean(locale && origin === resolveSiteUrl() && (website || gtm));
}

type EventName = "page_view" | "view_chart" | "preview_start" | "search" | "search_no_results" |
  "batch_download" | "download_start" | "download_success" | "download_error" | "guide_view" |
  "language_switch" | "community_click" | "filter_apply" | "pwa_install" | "donate_click";
type Data = {
  result_count?: number;
  method?: "single" | "batch";
  target_locale?: string;
  preview_type?: "audio" | "video" | "chart";
  difficulty?: DifficultyTone;
};
type Payload = Record<string, unknown>;

type Browser = Window & {
  dataLayer?: unknown[];
  clarity?: (...args: unknown[]) => void;
  umami?: { track: (transform: (base: Payload) => Payload) => Promise<unknown> };
};
let active = false;
let last = "";
let pending: ((base: Payload) => Payload)[] = [];

export function describePage(path: string) {
  const clean = path.split(/[?#]/)[0].replace(/\/$/, "") || "/";
  const chart = /^\/(charts|preview)\/(\d+)$/.exec(clean);
  const known = /^\/(about|changelog|charts|comments|community|donate|guide|library|license|links|live2d|music|notices|offline|preview|teams|versions)$/.exec(clean);
  if (chart) return { url: clean, page_type: chart[1] === "charts" ? "chart_detail" : "chart_preview", chart_id: chart[2] };
  if (clean === "/") return { url: "/", page_type: "home" };
  return known ? { url: clean, page_type: known[1] } : { url: "/other", page_type: "other" };
}

function load(src: string, attrs: Record<string,string> = {}, ready?: () => void) {
  const script = document.createElement("script");
  script.async = true;
  script.referrerPolicy = "no-referrer";
  script.src = src;
  for (const [key,value] of Object.entries(attrs)) script.setAttribute(key,value);
  if (ready) script.onload = ready;
  document.head.append(script);
}

function gtag(..._args: unknown[]) {
  // biome-ignore lint/complexity/noArguments: The Google tag consumes Arguments objects.
  (window as Browser).dataLayer?.push(arguments);
}

function sendUmami(transform: (base: Payload) => Payload) {
  const client = (window as Browser).umami;
  if (!client) {
    if (pending.length < 32) pending.push(transform);
    return;
  }
  try { void Promise.resolve(client.track(transform)).catch(() => {}); } catch { /* optional */ }
}

export function startAnalytics() {
  if (active || !enabled(location.origin)) return;
  active = true;
  const browser = window as Browser;
  if (website) load(`${endpoint}/script.js`, {
    "data-website-id": website, "data-host-url": endpoint, "data-auto-track": "false",
    "data-exclude-search": "true", "data-exclude-hash": "true",
  }, () => { if (active) pending.splice(0).forEach(sendUmami); });
  if (gtm) {
    browser.dataLayer ??= [];
    gtag("consent", "default", {
      analytics_storage: "denied", ad_storage: "denied",
      ad_user_data: "denied", ad_personalization: "denied",
    });
    gtag("consent", "update", { analytics_storage: "granted" });
    browser.dataLayer.push({ "gtm.start": Date.now(), event: "gtm.js", site_locale: locale });
    load(`https://www.googletagmanager.com/gtm.js?id=${gtm}`);
  }
}

function referrer() {
  try { return `${new URL(document.referrer).origin}/`; } catch { return ""; }
}

export function stopAnalytics() {
  active = false;
  pending = [];
  if (gtm) gtag("consent","update",{analytics_storage:"denied"});
  (window as Browser).clarity?.("consentv2",{analytics_Storage:"denied",ad_Storage:"denied"});
}

export function track(name: EventName, data: Data = {}) {
  if (!active) return;
  const {url,...page} = describePage(location.pathname);
  const fields = {site_locale:locale, ...page, ...data};
  const source = referrer();
  if (website) sendUmami(base => ({
    ...base, url, title:page.page_type, referrer:source,
    ...(name === "page_view" ? {} : {name, data:fields}),
  }));
  if (gtm) {
    // Reset optional fields so GTM does not carry an earlier chart or search into a later event.
    (window as Browser).dataLayer?.push({
      event: "inote_event", inote_event_name: name, site_locale: locale,
      page_type: page.page_type, page_location: location.origin + url,
      page_title: page.page_type, page_referrer: source,
      chart_id: page.chart_id ?? null, result_count: data.result_count ?? null,
      method: data.method ?? null, target_locale: data.target_locale ?? null,
      difficulty: data.difficulty ?? null, preview_type: data.preview_type ?? null,
    });
  }
}

export function pageView() {
  if (!active || last === location.pathname) return;
  last = location.pathname;
  const {page_type} = describePage(last);
  track("page_view");
  if (page_type === "chart_detail") track("view_chart");
  if (page_type === "guide") track("guide_view");
}
