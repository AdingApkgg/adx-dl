import { spawnSync } from "node:child_process";
import { expect, test } from "bun:test";
import { describePage, enabled } from "./site-analytics";

test("analytics never sends a query, fragment or unknown route", () => {
  expect(describePage("/charts/123/?q=private#personal")).toEqual({url:"/charts/123",page_type:"chart_detail",chart_id:"123"});
  expect(describePage("/preview/321?diff=5")).toEqual({url:"/preview/321",page_type:"chart_preview",chart_id:"321"});
  expect(describePage("/charts?q=private")).toEqual({url:"/charts",page_type:"charts"});
  expect(describePage("/users/alice")).toEqual({url:"/other",page_type:"other"});
  expect(describePage("/")).toEqual({url:"/",page_type:"home"});
});

test("preview and localhost stay out of production analytics", () => {
  expect(enabled("https://example.test")).toBe(false);
  expect(enabled("http://localhost:3310")).toBe(false);
});

test("consent gates both scripts, route views deduplicate and GTM fields reset", () => {
  const result = spawnSync(process.execPath, ["-e", `
    import {startAnalytics, stopAnalytics, pageView, track} from "./src/lib/site-analytics.ts";
    import assert from "node:assert/strict";
    globalThis.location = { origin:"https://adxdls.saop.cc", pathname:"/charts/123", search:"?q=secret" };
    const scripts = [], events = [];
    globalThis.window = { umami: {track: fn => events.push(fn({}))} };
    globalThis.document = { referrer:"https://example.org/private?q=secret", createElement: () => ({setAttribute(){}}), head:{ append:s=>scripts.push(s.src) } };
    pageView(); track("download_start");
    assert.equal(events.length,0);
    startAnalytics(); startAnalytics(); pageView(); pageView();
    assert.equal(scripts.length,2);
    assert.equal(events.length,2);
    assert.equal(events[1].data.chart_id,"123");
    location.pathname="/charts"; pageView(); track("search",{result_count:0});
    const layer = window.dataLayer.filter(d=>d.event==="inote_event");
    assert.equal(layer.length,4);
    assert.equal(layer[2].chart_id,null);
    assert.equal(layer[3].result_count,0);
    assert.equal(JSON.stringify([layer,events]).includes("secret"),false);
    stopAnalytics(); track("download_start");
    assert.equal(events.length,4);
  `], {
    cwd: new URL("../../", import.meta.url).pathname,
    env: { ...process.env, NEXT_PUBLIC_INOTE_LOCALE:"zh", NEXT_PUBLIC_UMAMI_ID:"test", NEXT_PUBLIC_GTM_ID:"GTM-TEST",
      NEXT_PUBLIC_INOTE_SITE_URLS: JSON.stringify(Object.fromEntries(["zh","en","zht","id","ja","ko","ms","vi","fil"].map(l => [l, l === "zh" ? "https://adxdls.saop.cc" : `https://${l}.example.org`]))),
    },
  });
  expect(result.stderr.toString()).toBe("");
  expect(result.status).toBe(0);
});
