// From the repo root: ACCEPTANCE_PLAYWRIGHT_PATH=/absolute/path/to/playwright/index.mjs \
//   node apps/community/test/acceptance/play-browser.mjs
// Uses /usr/bin/chromium by default (override with ACCEPTANCE_CHROMIUM_PATH).
import assert from "node:assert/strict";
import { cp, mkdir, mkdtemp, readFile, rm, symlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { isDeepStrictEqual } from "node:util";
import { compile } from "@inlang/paraglide-js";
import tailwindcss from "@tailwindcss/vite";
import { Hono } from "hono";
import { build, createServer, preview } from "vite";

const root = fileURLToPath(new URL("../../", import.meta.url));
const playwrightPath = process.env.ACCEPTANCE_PLAYWRIGHT_PATH;
const { chromium } = await import(playwrightPath ? pathToFileURL(playwrightPath).href : "playwright");
const messages = JSON.parse(await readFile(join(root, "messages/en.json"), "utf8"));
function label(key, inputs = {}) {
  assert.equal(typeof messages[key], "string", `Missing English message: ${key}`);
  return messages[key].replace(/\{(\w+)\}/g, (_, name) => inputs[name]);
}

const chartId = "900001";
const version1 = "6a3bbec7-173f-41f0-93cd-bbc335c53d08";
const version2 = "6a3bbec7-173f-41f0-93cd-bbc335c53d09";
const difficulty = 5;
const currentRule = "c2ed50a";
const legacyRule = "b71c722";
const slots = [4, difficulty];
const title = "WM browser fixture";
const artist = "Local acceptance";
const chartPath = `/en/charts/${chartId}`;
const playPath = `${chartPath}/play?difficulty=${difficulty}`;
const historyPath = "/en/play/history";
const chartApi = `/api/v1/charts/${chartId}`;
const heatApi = "/api/v1/stats/play";
const scoreHistoryApi = "/api/v1/play-scores/history";
const scoreBoardApi = `/api/v1/play-scores/charts/${chartId}`;
const completedPlay = { publicId: chartId, versionId: version1, difficulty };
const [owner, otherAccount] = ["Alice", "Bob"].map((name, index) => ({
  id: `fixture-account-${index}`, publicId: String(index + 1), name: `WM ${name}`, status: "active", image: null,
}));
const duration = 4;
const noteTimes = [1, 2]; // &first=1, then quarter notes at 60 BPM; lane 8 is KeyQ.
const maidata = `&title=${title}\n&artist=${artist}\n&first=1.0\n&inote_4=(60){4}1,1,E\n&inote_5=(60){4}8,8,E\n`;

const flac = await readFile(join(root, "test/fixtures/silence.flac"));
const audioEtag = `"sha256-${"a".repeat(64)}"`;

function chart(versionId) {
  return {
    id: "wm-fixture", publicId: chartId, versionId, ordinal: versionId === version1 ? 1 : 2,
    title, artist, author: null, tags: [], description: "", credits: "", releaseNote: "",
    publishedAt: "2026-01-01T00:00:00Z", updatedAt: "2026-01-01T00:00:00Z", sourceSize: flac.length,
    summary: {
      title, artist, warnings: [], hasCover: false, audio: { mime: "audio/flac", size: flac.length },
      difficulties: slots.map(slot => ({ difficulty: slot, level: "1", noteCount: 2, durationMs: 2000, previewSupported: true })),
    },
  };
}

// This bootstrap uses the actual manifest paths, route modules and loaders. Only
// the framework SSR shell and HTTP server are replaced; all API reads are fixtures.
function browserEntry(localeRoute) {
  const files = ["home", "leaderboard", "public-chart-detail", "public-chart-play", "play-catalog", "play-local", "play-history"];
  const entries = files.map(file => {
    const match = localeRoute.children.find(route => route.file === `routes/${file}.tsx`);
    assert.ok(match?.index || match?.path, `Missing Community route: ${file}`);
    return { file: match.file, route: match.index ? { index: true } : { path: match.path } };
  });
  return `
import { createElement as h } from "react";
import { createRoot } from "react-dom/client";
import { createBrowserRouter, RouterProvider, useLoaderData } from "react-router";
import { QueryClientProvider } from "@tanstack/react-query";
import { getBrowserQueryClient, makeBrowserLoaderContext } from "/src/client/lib/browser.ts";
import { AppProviders } from "/src/client/components/app-providers.tsx";
import "/src/client/app.css";
${entries.map(({ file }, i) => `import * as route${i} from ${JSON.stringify(`/src/client/${file}`)};`).join("\n")}
const routes = [${entries.map(({ route }, i) => `{ ...${JSON.stringify(route)}, module: route${i} }`).join(",")}];
const router = createBrowserRouter([{
  path: ${JSON.stringify(localeRoute.path)},
  HydrateFallback: () => null,
  children: routes.map(({ module, ...route }) => ({
    ...route,
    loader: module.loader && (args => module.loader({ ...args, url: new URL(args.request.url) })),
    shouldRevalidate: module.shouldRevalidate,
    Component: () => h(module.default, { loaderData: useLoaderData() }),
  })),
}], { getContext: makeBrowserLoaderContext });
createRoot(document.getElementById("root")).render(h(QueryClientProvider, { client: getBrowserQueryClient() },
  h(AppProviders, null, h("header", null, h("button", { type: "button" }, "Fixture site navigation")), h(RouterProvider, { router }))));`;
}

const emptyPage = { items: [], nextCursor: null };
const emptyGroup = { ...emptyPage, status: "ready", total: 0 };

// Shared by isolated contexts like fixtures on one server. Private runs and
// public entries are different stores; only explicit score mutations move either.
function scoreFixture() {
  const runs = new Map();
  const published = new Map();
  const writes = [];
  const boardReads = [];
  function respond(request, url, account) {
    const { pathname: path, searchParams: query } = url;
    const method = request.method();
    const actor = request.headers()["x-astrodx-actor"];
    const owned = [...runs.values()].filter(row => row.userId === account?.id).map(row => row.record);
    const scope = { versionId: query.get("versionId"), difficulty: Number(query.get("difficulty")), ruleVersion: query.get("ruleVersion") ?? legacyRule };
    const queryParams = Object.fromEntries(query);
    const boardQuery = [version1, version2].includes(scope.versionId) && slots.includes(scope.difficulty)
      && [currentRule, legacyRule].includes(scope.ruleVersion)
      && isDeepStrictEqual(queryParams, { versionId: scope.versionId, difficulty: String(scope.difficulty),
        ...(query.has("ruleVersion") ? { ruleVersion: scope.ruleVersion } : {}) });
    const inScope = row => row.versionId === scope.versionId && row.difficulty === scope.difficulty && row.ruleVersion === scope.ruleVersion;
    if (method === "GET" && actor === account?.id) {
      if (path === scoreBoardApi && boardQuery) {
        boardReads.push({ account: account?.id ?? null, ...scope });
        const rows = [...published.values()].filter(row => inScope(row.record));
        return { ...scope, items: rows.map(row => row.entry), own: rows.find(row => row.userId === actor)?.entry ?? null };
      }
      if (path === scoreHistoryApi && account) {
        const items = owned.filter(row => (!query.has("chartId") || query.get("chartId") === row.chartId)
          && (!query.has("versionId") || (row.versionId === scope.versionId && row.difficulty === scope.difficulty))
          && (!query.has("ruleVersion") || row.ruleVersion === scope.ruleVersion));
        return { items, best: query.has("versionId") ? items[0] ?? null : null };
      }
    }
    if (!account || actor !== account.id) return null;
    const body = method === "POST" ? request.postDataJSON() : undefined;
    if (method === "POST" && path === scoreHistoryApi && body?.chartId === chartId && body.versionId === version1 && body.difficulty === difficulty) {
      writes.push({ method, path, actor, body });
      const key = `${account.id}:${body.id}`;
      if (!runs.has(key)) runs.set(key, { userId: account.id, record: body });
      return { record: runs.get(key).record };
    }
    const candidate = owned.find(row => row.id === body?.runId);
    if (method === "POST" && path === scoreBoardApi && candidate && isDeepStrictEqual(body, { versionId: candidate.versionId,
      difficulty: candidate.difficulty, ruleVersion: candidate.ruleVersion, runId: candidate.id })) {
      writes.push({ method, path, actor, body });
      const { achievement, dxScore, dxMax, combo, notes } = candidate;
      const entry = { player: { name: account.name, publicId: account.publicId }, achievement, dxScore, dxMax, combo, notes, submittedAt: new Date(candidate.at).toISOString() };
      published.set(`${account.id}:${candidate.ruleVersion}`, { userId: account.id, record: candidate, entry });
      return { improved: true, own: entry };
    }
    if (method === "DELETE" && path === scoreBoardApi && boardQuery && owned.some(inScope)) {
      writes.push({ method, path, actor, scope });
      return { removed: published.delete(`${account.id}:${scope.ruleVersion}`) };
    }
    return null;
  }
  function seed(userId, record) { runs.set(`${userId}:${record.id}`, { userId, record }); }
  return { respond, writes, boardReads, seed };
}

async function makeContext(browser, origin, version, errors, { heat = [], account, scores, mobile = false } = {}) {
  const context = await browser.newContext({
    baseURL: origin, locale: "en", serviceWorkers: "block", reducedMotion: "reduce",
    ...(mobile ? { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true } : {}),
  });
  context.on("weberror", error => errors.push(error.error().stack));
  context.on("response", response => {
    if (response.status() >= 400 && !response.url().endsWith("/api/v1/me")) errors.push(`HTTP ${response.status()}: ${response.url()}`);
  });
  await context.route("**/*", async route => {
    const request = route.request();
    const url = new URL(request.url());
    const path = url.pathname;
    if (url.origin === origin && scores && (path === scoreHistoryApi || path === scoreBoardApi)) {
      const response = scores.respond(request, url, account);
      if (response) return route.fulfill({ json: response });
      errors.push(`Invalid score fixture request: ${request.method()} ${url.pathname}${url.search} (${account?.id ?? "guest"}; actor ${request.headers()["x-astrodx-actor"] ?? "none"})`);
      return route.abort();
    }
    if (url.origin === origin && request.method() === "POST" && path === heatApi) {
      const body = request.postDataJSON();
      heat.push(body);
      if (slots.some(slot => isDeepStrictEqual(body, { publicId: chartId, versionId: version(), difficulty: slot }))) return route.fulfill({ status: 204 });
      errors.push(`Invalid play heat payload: ${JSON.stringify(body)}`);
      return route.abort();
    }
    // Keep detail view telemetry separate from completed-run heat and score writes.
    if (url.origin === origin && request.method() === "POST" && path === "/api/v1/stats/activity"
      && request.headers().referer === `${origin}${chartPath}`) {
      const body = request.postDataJSON();
      if (body?.metric === "views" && body.publicIds?.length === 1 && body.publicIds[0] === chartId) {
        return route.fulfill({ status: 204 });
      }
    }
    if (url.origin === origin && ["GET", "HEAD"].includes(request.method()) && path === `${chartApi}/versions/${version()}/assets/audio`) {
      const headers = { etag: audioEtag, "content-type": "audio/flac", "content-length": String(flac.length) };
      return route.fulfill({ headers, ...(request.method() === "GET" ? { body: flac } : {}) });
    }
    if (url.origin === origin && request.method() === "GET") {
      if (!path.startsWith("/api/")) return route.continue();
      if (path === "/api/v1/charts" && url.searchParams.get("preview") === "1") return route.fulfill({ json: { items: [chart(version())], nextCursor: null } });
      if (path === chartApi) return route.fulfill({ json: chart(version()) });
      if (path === `${chartApi}/related` || path === `${chartApi}/public-lists`) return route.fulfill({ json: [] });
      if (path === "/api/v1/me") return route.fulfill(account ? { json: account } : { status: 401, json: {} });
      const stats = { views: 0, downloads: 0, likes: 0, favorites: 0, plays: heat.length };
      if (path === `/api/v1/stats/charts/${chartId}`) return route.fulfill({ json: { ...stats, liked: false } });
      if (path === "/api/v1/stats/leaderboard" && isDeepStrictEqual(Object.fromEntries(url.searchParams), { days: "7", sort: "plays" })) {
        return route.fulfill({ json: { items: heat.length ? [{ ...stats, publicId: chartId, title }] : [] } });
      }
      if (path === "/api/v1/discovery") return route.fulfill({ json: {
        daily: null, randomAvailable: false, collected: emptyGroup, updated: emptyGroup, lists: emptyGroup, tags: emptyGroup,
      } });
      if (path === "/api/v1/site/notices") return route.fulfill({ json: emptyPage });
      if (path === "/api/v1/site/featured") return route.fulfill({ json: { revision: 0, ids: [], items: [] } });
      if (path === `/api/v1/discussions/charts/${chartId}`) return route.fulfill({ json: { items: [], count: 0, relatedTopics: [], nextCursor: null } });
      if (path === `${chartApi}/versions/${version()}/assets/maidata`) return route.fulfill({ contentType: "text/plain; charset=utf-8", body: maidata });
    }
    errors.push(`Unexpected request: ${request.method()} ${url.href}`);
    return route.abort();
  });
  return context;
}

async function records(page) {
  // Read-only snapshot, and fail rather than create a missing DB/store in the test.
  return page.evaluate(() => new Promise((resolve, reject) => {
    const open = indexedDB.open("adxc-play-records");
    open.onupgradeneeded = () => open.transaction.abort();
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result;
      try {
        const tx = db.transaction("records", "readonly");
        const request = tx.objectStore("records").getAll();
        tx.oncomplete = () => resolve(request.result);
        tx.onabort = () => reject(tx.error);
      } catch (error) {
        reject(error);
      } finally {
        db.close();
      }
    };
  }));
}

async function observeAudio(page, inputMode = false) {
  // Observe native decoded source scheduling. Inject input in the browser against
  // the real output clock (no host RPC latency, sleeps, or stubs of audio/judge).
  await page.addInitScript(({ duration, noteTimes, inputMode }) => {
    const state = { starts: 0, dispatched: 0, hitNotes: Boolean(inputMode) };
    window.wmAcceptance = state;
    function hitLaneEight() {
      if (inputMode === "serial") {
        window.wmPanel.send(4);
        window.wmPanel.send(0);
        return;
      }
      if (!inputMode) {
        window.dispatchEvent(new KeyboardEvent("keydown", { code: "KeyQ", key: "q", bubbles: true }));
        window.dispatchEvent(new KeyboardEvent("keyup", { code: "KeyQ", key: "q", bubbles: true }));
        return;
      }
      const canvas = document.querySelector("canvas");
      const box = canvas.getBoundingClientRect();
      // Lane 8 sits at 11:30 on the outer ring.
      const input = { pointerId: 1, pointerType: "touch", bubbles: true, cancelable: true,
        clientX: box.left + (0.5 - 0.43 * Math.sin(Math.PI / 8)) * box.width,
        clientY: box.top + (0.5 - 0.43 * Math.cos(Math.PI / 8)) * box.height };
      canvas.dispatchEvent(new PointerEvent("pointerdown", input));
      canvas.dispatchEvent(new PointerEvent("pointerup", input));
    }
    const start = AudioBufferSourceNode.prototype.start;
    AudioBufferSourceNode.prototype.start = function (...args) {
      start.apply(this, args);
      if (this.buffer?.duration !== duration) return;
      state.starts++;
      if (!state.hitNotes) return;
      const context = this.context;
      const [when, offset] = args;
      let index = 0;
      function frame() {
        if (context.state === "closed") return;
        const ts = context.getOutputTimestamp();
        const output = ts.performanceTime > 0 ? ts.contextTime + (performance.now() - ts.performanceTime) / 1000 : 0;
        if (output >= when - offset + noteTimes[index]) {
          hitLaneEight();
          state.dispatched++;
          index++;
        }
        if (index < noteTimes.length) requestAnimationFrame(frame);
      }
      requestAnimationFrame(frame);
    };
  }, { duration, noteTimes, inputMode });
}

async function assertImmersive(page) {
  const stage = page.getByRole("dialog", { name: label("play_title"), exact: true });
  const size = await stage.boundingBox({ timeout: 1000 });
  const viewport = await page.evaluate(() => ({ width: innerWidth, height: innerHeight }));
  assert.ok(size && size.x === 0 && size.y === 0 && Math.abs(size.width - viewport.width) <= 1
    && Math.abs(size.height - viewport.height) <= 1, "the game occupies the entire viewport");
  const progress = await stage.getByRole("progressbar", { name: label("play_progress"), exact: true }).boundingBox();
  assert.ok(progress && Math.abs(progress.x) <= 1 && Math.abs(progress.width - viewport.width) <= 1
    && Math.abs(progress.y + progress.height - viewport.height) <= 1, "progress runs along the full bottom edge");
  const navigation = page.getByText("Fixture site navigation", { exact: true });
  assert.ok(await navigation.evaluate(button => {
    button.focus();
    return document.activeElement !== button;
  }), "site navigation cannot steal focus during play");
}

async function begin(page) {
  const starts = await page.evaluate(() => window.wmAcceptance.starts);
  await page.getByRole("button", { name: label("play_prepare"), exact: true }).click();
  await page.locator("canvas").filter({ visible: true }).waitFor();
  await assertImmersive(page);
  await page.getByRole("button", { name: label("play_start"), exact: true }).click();
  await page.waitForFunction(count => window.wmAcceptance.starts === count + 1, starts);
}

async function accept(browser, origin, errors, scores) {
  let version = version1;
  const heat = [];
  const context = await makeContext(browser, origin, () => version, errors, { heat, scores });
  const page = await context.newPage();
  page.setDefaultTimeout(12000);
  const audioRequests = [];
  page.on("request", request => {
    if (new URL(request.url()).pathname === `${chartApi}/versions/${version}/assets/audio`) audioRequests.push(request.method());
  });
  await observeAudio(page);
  const button = (key, scope = page) => scope.getByRole("button", { name: label(key), exact: true });
  const status = key => page.getByRole("status").filter({ hasText: label(key) });
  const result = page.getByRole("region", { name: label("play_result"), exact: true });
  const slider = page.getByRole("slider", { name: label("play_settings_volume"), exact: true });
  const lobby = button("play_prepare");
  const pick = () => page.getByRole("radio", { checked: true });

  await page.goto(chartPath);
  const entry = page.getByRole("link", { name: label("play_title"), exact: true });
  assert.equal(await entry.getAttribute("href"), `${chartPath}/play`);
  await entry.click();
  await page.waitForURL(`${chartPath}/play`);
  await lobby.waitFor();
  assert.equal(await pick().inputValue(), "4", "default difficulty");
  await pick().focus();
  await page.keyboard.press("ArrowRight");
  await page.waitForURL(playPath);
  await page.locator(`input[type=radio][value="${difficulty}"]:checked`).waitFor({ state: "attached" });
  assert.equal(await pick().inputValue(), String(difficulty), "difficulty is keyboard selectable");
  await page.goto(playPath);
  await lobby.waitFor();
  assert.equal(await pick().inputValue(), String(difficulty), "query-selected difficulty");
  const settings = button("play_settings_title");
  const openAudio = () => button("play_settings_audio").click();
  assert.equal(await slider.count(), 0, "settings do not compete with primary start action");
  await settings.click();
  await page.waitForURL(`${playPath}&view=settings`);
  const settingsHeading = page.getByRole("heading", { name: label("play_settings_title"), level: 1, exact: true });
  await settingsHeading.waitFor();
  assert.equal(await lobby.count(), 0, "setup is not rendered under the settings scene");
  assert.ok(await settingsHeading.evaluate(node => node === document.activeElement), "focus enters settings");
  await openAudio();
  assert.equal(await slider.inputValue(), "80", "fresh settings");
  await slider.press("ArrowLeft");
  assert.equal(await slider.inputValue(), "79");
  await page.goBack();
  await settings.waitFor();
  assert.ok(await settings.evaluate(node => node === document.activeElement), "browser back restores the settings entry focus");
  await page.goto(`${playPath}&view=settings`);
  await settingsHeading.waitFor();
  await openAudio();
  assert.equal(await slider.inputValue(), "79", "settings survive a direct reload");
  await button("play_back_lobby").click();
  await settings.waitFor();
  assert.equal(await pick().inputValue(), String(difficulty), "returning preserves the difficulty");
  assert.equal(await slider.count(), 0, "settings can be closed without discarding edits");
  console.log("OK public chart entry, difficulty query and standalone settings persistence");

  const runOptions = page.getByRole("button", { name: "Practice and mods", exact: true });
  await runOptions.click({ timeout: 2500 });
  await page.getByRole("spinbutton", { name: "Start (seconds)" }).fill("0.5");
  await page.getByRole("spinbutton", { name: "End (seconds)" }).fill("1.5");
  await page.getByRole("spinbutton", { name: "Playback rate" }).fill("1.5");
  await page.getByRole("button", { name: "Prepare practice", exact: true }).click();
  await assertImmersive(page);
  await button("play_start").click();
  await result.waitFor();
  await status("play_practice_result").waitFor();
  assert.equal(await result.locator('[data-judgment="miss"] dd').textContent(), "1", "only one note is inside the explicit practice segment");
  assert.deepEqual(await records(page), [], "segment must not save a score");
  assert.deepEqual(heat, [], "segment must not report heat");
  await button("play_back_lobby").click();
  await runOptions.click();
  assert.equal(await page.getByRole("spinbutton", { name: "Start (seconds)" }).inputValue(), "0.5", "restore segment draft for next practice");
  await runOptions.click();
  console.log("OK segment practice uses a separate launch, retains its draft and does not report a score or heat");

  const firstRunRequests = audioRequests.length;
  await begin(page);
  assert.deepEqual(audioRequests.slice(firstRunRequests), ["GET"], "normal Prepare fetches audio once");
  await page.keyboard.press("Escape");
  await button("play_resume").waitFor();
  await button("play_restart").click();
  await button("play_start").waitFor();
  await assertImmersive(page);
  assert.deepEqual(audioRequests.slice(firstRunRequests), ["GET", "HEAD"], "restart reauthorizes and does not download audio again");
  assert.deepEqual(heat, [], "restart has not completed a play");
  await page.evaluate(() => { window.wmAcceptance.hitNotes = true; });
  await button("play_start").click();
  // The fresh attempt is recordable. It still plays the outro after both notes settle.
  await page.waitForFunction(() => {
    const progress = document.querySelector("progress");
    return progress && progress.value >= 0.75 && progress.value < 1;
  });
  assert.deepEqual(heat, [], "no heat before natural EOF");
  const [heatResponse] = await Promise.all([
    page.waitForResponse(response => response.url() === `${origin}${heatApi}` && response.request().method() === "POST"),
    result.waitFor(),
    status("play_saved").waitFor(),
  ]);
  assert.ok(heatResponse.ok());
  assert.equal(await page.getByRole("dialog", { name: label("play_title"), exact: true }).count(), 0);
  await page.getByRole("button", { name: "Fixture site navigation" }).waitFor();
  assert.deepEqual(heat, [completedPlay], "one heat event, no guest score payload");
  assert.equal(await page.evaluate(() => window.wmAcceptance.dispatched), noteTimes.length);
  const before = await records(page);
  assert.equal(before.length, 1);
  const [best] = before;
  assert.deepEqual([best.chartId, best.versionId, best.difficulty, best.title], [chartId, version1, difficulty, title]);
  assert.equal(best.ruleVersion, currentRule);
  assert.equal(best.notes, noteTimes.length);
  assert.equal(Object.values(best.counts).reduce((a, b) => a + b, 0), noteTimes.length);
  assert.ok(best.counts.miss < best.notes && best.combo > 0, `No judged hit: ${JSON.stringify(best.counts)}`);
  const missLabel = result.getByText(label("play_history_miss"), { exact: true });
  assert.equal(await missLabel.locator("xpath=following-sibling::dd").textContent(), String(best.counts.miss));

  const pb = page.getByText(label("play_best", { value: best.achievement.toFixed(4) }), { exact: true });
  await page.reload();
  await pb.waitFor();
  assert.deepEqual(await records(page), before);
  console.log(`OK real Web Audio + KeyQ judge, result, reload and local PB (${JSON.stringify(best.counts)})`);

  await begin(page);
  await page.keyboard.press("Escape");
  await button("play_resume").waitFor();
  await page.keyboard.press("Escape");
  await assertImmersive(page);
  assert.deepEqual(await records(page), before, "pause itself must not save");
  await button("play_abandon").click();
  await pb.waitFor();
  assert.ok(await lobby.evaluate(node => node === document.activeElement), "leaving the stage restores lobby focus");
  assert.equal(await result.count(), 0, "abandon returns to lobby without result");
  assert.deepEqual(await records(page), before, "abandon must not save");

  await begin(page);
  await button("play_pause").click();
  await button("play_resume").click();
  await result.waitFor();
  await status("play_practice_result").waitFor();
  assert.equal(await status("play_saved").count(), 0);
  assert.deepEqual(await records(page), before, "resumed practice must not save");
  await button("play_back_lobby").click();
  await pb.waitFor();
  assert.deepEqual(heat, [completedPlay], "pause, abandon and resumed practice must not send heat");
  console.log("OK only natural EOF sends heat; pause, abandon and resumed practice do not change ranked PB/storage");

  version = version2;
  await page.reload();
  await lobby.waitFor();
  assert.equal(await pb.count(), 0, "v1 history must not become v2's PB");
  version = version1;
  await page.reload();
  await pb.waitFor();
  await page.getByRole("link", { name: label("play_records_nav"), exact: true }).click();
  await page.waitForURL(historyPath);
  const row = page.getByRole("listitem").filter({ has: page.getByRole("heading", { name: title, exact: true, level: 3 }) });
  await row.getByText(label("play_history_version", { version: version1 }), { exact: true }).waitFor();
  const other = await makeContext(browser, origin, () => version1, errors, { scores });
  try {
    const cleanPage = await other.newPage();
    await cleanPage.goto(historyPath);
    await cleanPage.getByRole("status").filter({ hasText: label("play_history_empty") }).waitFor();
    assert.deepEqual(await records(cleanPage), [], "another browser profile must not see the run");
  } finally {
    await other.close();
  }
  await button("play_history_remove", row).click();
  await button("play_history_remove", page.getByRole("alertdialog")).click();
  await status("play_history_empty").waitFor();
  assert.deepEqual(await records(page), []);
  await page.reload();
  await status("play_history_empty").waitFor();
  await page.goto(playPath);
  await button("play_chart_records").click();
  await status("play_history_empty").waitFor();
  assert.equal(await pb.count(), 0, "removed record must not return as PB");
  console.log("OK version-scoped PB, browser-local history and durable removal");

  await page.goto("/en");
  const heatSection = page.getByRole("region", { name: label("home_play_heat_title"), exact: true });
  await heatSection.getByRole("link", { name: title, exact: true }).waitFor();
  await heatSection.getByText(label("home_play_heat_count", { count: String(heat.length) }), { exact: true }).waitFor();
  await heatSection.getByRole("link", { name: label("discovery_more"), exact: true }).click();
  await page.waitForURL("/en/leaderboard?days=7&sort=plays");
  const rank = page.getByRole("listitem").filter({ has: page.getByRole("link", { name: title, exact: true }) });
  await rank.getByText(label("stats_plays"), { exact: true }).locator("xpath=following-sibling::dd").filter({ hasText: /^1$/ }).waitFor();
  assert.deepEqual(heat, [completedPlay], "no retry or additional guest writes after navigation");
  await context.close();
  console.log("OK completed play heat appears on home and community ranking");
}

async function acceptAccount(browser, origin, errors, scores) {
  async function open(account) {
    const context = await makeContext(browser, origin, () => version1, errors, { account, scores });
    const page = await context.newPage();
    page.setDefaultTimeout(12000);
    return { context, page };
  }
  const text = (scope, key, inputs) => scope.getByText(label(key, inputs), { exact: true });
  const action = (scope, key) => scope.getByRole("button", { name: label(key), exact: true });
  const board = page => page.getByRole("region", { name: label("play_scores_title"), exact: true });
  const accountHistory = page => page.getByRole("region", { name: label("play_account_history_title"), exact: true });
  const runRow = page => accountHistory(page).getByRole("listitem").filter({ has: page.getByRole("heading", { name: title, exact: true, level: 3 }) });
  async function showHistory(page, score) {
    await text(accountHistory(page), "play_account_history_note").waitFor();
    const row = runRow(page);
    await text(row, "play_history_version", { version: version1 }).waitFor();
    const achievement = new Intl.NumberFormat("en", { style: "percent", minimumFractionDigits: 4, maximumFractionDigits: 4 }).format(score.achievement / 100);
    await row.getByText(achievement, { exact: true }).waitFor();
  }
  async function showBoard(page, score) {
    const section = board(page);
    await text(section, "play_scores_note").waitFor();
    if (!score) return text(section, "play_scores_empty").waitFor();
    const row = section.getByRole("row").filter({ has: page.getByRole("link", { name: owner.name, exact: true }) });
    await row.getByRole("cell", { name: `${score.achievement.toFixed(4)}%`, exact: true }).waitFor();
  }
  const { context, page } = await open(owner);
  await observeAudio(page);
  await page.goto(playPath);
  await page.evaluate(() => { window.wmAcceptance.hitNotes = true; });
  await begin(page);
  await text(page, "play_account_saved").waitFor();
  assert.equal(scores.writes.length, 1, "finish saves privately without publishing");
  const [{ method, path, actor, body: score }] = scores.writes;
  assert.deepEqual({ method, path, actor }, { method: "POST", path: scoreHistoryApi, actor: owner.id });
  assert.equal(score.title, title);
  assert.equal(score.ruleVersion, currentRule);
  assert.equal(score.notes, noteTimes.length);
  assert.ok(score.counts.miss < score.notes);
  const hasLocalStore = await page.evaluate(async () => (await indexedDB.databases()).some(db => db.name === "adxc-play-records"));
  if (hasLocalStore) assert.deepEqual(await records(page), [], "account run must not leak into guest storage");

  await page.goto(historyPath);
  await showHistory(page, score);
  await page.reload();
  await showHistory(page, score);
  await context.close();

  const same = await open(owner);
  await same.page.goto(historyPath);
  await showHistory(same.page, score);
  const other = await open(otherAccount);
  await other.page.goto(historyPath);
  await text(accountHistory(other.page), "play_history_empty").waitFor();
  assert.equal(await runRow(other.page).count(), 0, "another account cannot see the private run");
  await other.context.close();
  console.log("OK account-only score POST with actor, persisted history across reload and same-account browser, isolated from another account");

  const guest = await open();
  const firstRead = scores.boardReads.length;
  const legacy = { ...score, id: "0a3bbec7-173f-41f0-93cd-bbc335c53d08", ruleVersion: legacyRule, achievement: 75 };
  scores.seed(owner.id, legacy);
  await guest.page.goto(playPath);
  await action(guest.page, "play_scores_title").click();
  await showBoard(guest.page);
  assert.ok(scores.boardReads.slice(firstRead).some(read => isDeepStrictEqual(read, { account: null, versionId: version1, difficulty, ruleVersion: currentRule })));
  assert.equal(scores.writes.length, 1, "private score absent from public board and no mutation on reads");
  await same.page.goto(playPath);
  await text(same.page, "play_account_best", { value: score.achievement.toFixed(4) }).waitFor();
  await action(same.page, "play_scores_title").click();
  await action(board(same.page), "play_scores_share_best").click();
  const share = same.page.getByRole("alertdialog", { name: label("play_scores_share_title"), exact: true });
  await share.waitFor();
  assert.equal(scores.writes.length, 1, "opening the share confirmation does not publish");
  await action(share, "play_scores_share_confirm").click();
  await showBoard(same.page, score);
  assert.deepEqual(scores.writes[1], {
    method: "POST", path: scoreBoardApi, actor: owner.id, body: { versionId: version1, difficulty, ruleVersion: currentRule, runId: score.id },
  });
  await guest.page.reload();
  await action(guest.page, "play_scores_title").click();
  await showBoard(guest.page, score);
  const rule = guest.page.getByRole("combobox", { name: label("play_score_rule_label"), exact: true });
  await rule.selectOption(legacyRule);
  await showBoard(guest.page);
  assert.ok(scores.boardReads.some(read => isDeepStrictEqual(read, { account: null, versionId: version1, difficulty, ruleVersion: legacyRule })));
  await rule.selectOption(currentRule);
  await showBoard(guest.page, score);

  const ownerRule = same.page.getByRole("combobox", { name: label("play_score_rule_label"), exact: true });
  await ownerRule.selectOption(legacyRule);
  await action(board(same.page), "play_scores_share_best").click();
  await action(share, "play_scores_share_confirm").click();
  await showBoard(same.page, legacy);
  assert.deepEqual(scores.writes[2], {
    method: "POST", path: scoreBoardApi, actor: owner.id, body: { versionId: version1, difficulty, ruleVersion: legacyRule, runId: legacy.id },
  });
  await ownerRule.selectOption(currentRule);
  await showBoard(same.page, score);
  await action(board(same.page), "play_scores_remove").click();
  const withdraw = same.page.getByRole("alertdialog", { name: label("play_scores_remove_title"), exact: true });
  await action(withdraw, "play_scores_remove").click();
  await showBoard(same.page);
  assert.deepEqual(scores.writes.slice(3), [{ method: "DELETE", path: scoreBoardApi, actor: owner.id,
    scope: { versionId: version1, difficulty, ruleVersion: currentRule } }]);
  await guest.page.reload();
  await action(guest.page, "play_scores_title").click();
  await showBoard(guest.page);
  await rule.selectOption(legacyRule);
  await showBoard(guest.page, legacy);
  await guest.context.close();
  await same.context.close();
  console.log("OK unverified public score board, explicit publish/withdraw, withdrawal preserves private history");
}

async function acceptMobile(browser, origin, errors, scores) {
  const context = await makeContext(browser, origin, () => version1, errors, { scores, mobile: true });
  try {
    const page = await context.newPage();
    page.setDefaultTimeout(12000);
    await observeAudio(page, true);
    const button = key => page.getByRole("button", { name: label(key), exact: true });
    async function fitsViewport() {
      assert.ok(await page.evaluate(() => innerWidth === 390 && document.documentElement.scrollWidth <= innerWidth),
        "mobile layout must use the device viewport without horizontal scrolling");
    }
    await page.goto(playPath);
    await button("play_prepare").waitFor();
    await fitsViewport();
    await button("play_settings_title").tap();
    await button("play_settings_audio").tap();
    await page.getByRole("slider", { name: label("play_settings_volume"), exact: true }).waitFor();
    await fitsViewport();
    await button("play_back_lobby").tap();
    await button("play_prepare").tap();
    await button("play_start").waitFor();
    await assertImmersive(page);
    const field = page.getByLabel(label("play_field"), { exact: true });
    async function assertSquareField(minSize, viewportHeight) {
      const box = await field.boundingBox();
      assert.ok(box && box.width >= minSize && Math.abs(box.width - box.height) <= 1
        && box.y >= 0 && box.y + box.height <= viewportHeight + 1, "mobile touch field stays large, square and on screen");
    }
    await assertSquareField(360, 844);
    await fitsViewport();
    await page.setViewportSize({ width: 844, height: 390 });
    await assertImmersive(page);
    await assertSquareField(360, 390);
    await page.setViewportSize({ width: 390, height: 844 });
    await button("play_start").tap();
    await page.getByRole("status").filter({ hasText: label("play_saved") }).waitFor();
    const [run] = await records(page);
    assert.ok(run?.notes === 2 && run.counts.miss < 2, "the touch lane must reach the actual judge");
    await fitsViewport();
  } finally {
    await context.close();
  }
  console.log("OK mobile settings, immersive portrait/landscape square field, touch judge and results");
}

async function acceptSerial(browser, origin, errors, scores) {
  const heat = [];
  const context = await makeContext(browser, origin, () => version1, errors, { heat, scores });
  try {
    const page = await context.newPage();
    await page.addInitScript(() => {
      const serial = new EventTarget();
      const port = new EventTarget();
      let reader;
      const state = {
        choices: 0, closed: 0, commands: [], options: null,
        send: (laneEight) => reader.enqueue(Uint8Array.of(40, 0, laneEight, 0, 0, 0, 0, 0, 41)),
        lose: () => { reader.close(); port.dispatchEvent(new Event("disconnect")); },
      };
      port.getInfo = () => ({ usbVendorId: 0x1209, usbProductId: 0x3456 });
      port.open = async (options) => {
        state.options = options;
        port.readable = new ReadableStream({ start(controller) { reader = controller; } });
        port.writable = new WritableStream({ write(chunk) { state.commands.push(new TextDecoder().decode(chunk)); } });
      };
      port.close = async () => {
        if (port.readable.locked || port.writable.locked) throw new Error("Serial close while streams are locked");
        state.closed++;
      };
      serial.getPorts = async () => [port];
      serial.requestPort = async () => {
        if (!navigator.userActivation.isActive) throw new DOMException("Gesture required", "SecurityError");
        state.choices++;
        return port;
      };
      Object.defineProperty(navigator, "serial", { configurable: true, value: serial });
      window.wmPanel = state;
    });
    await observeAudio(page, "serial");
    const document = await page.goto(`${playPath}&view=settings`);
    assert.match((await document?.headerValue("permissions-policy")) ?? "", /\bserial=\(self\)/u,
      "the actual Community document policy must permit same-origin Web Serial");
    const button = (name) => page.getByRole("button", { name: label(name), exact: true });
    await button("play_panel_title").click({ timeout: 3500 });
    const aButtons = page.getByRole("checkbox", { name: label("play_panel_a_buttons") });
    assert.equal(await aButtons.isChecked(), true);
    await aButtons.uncheck();
    await page.reload();
    await button("play_panel_title").click();
    assert.equal(await aButtons.isChecked(), false, "mapping preference survives reload");
    await aButtons.check();
    assert.equal(await page.evaluate(() => window.wmPanel.choices), 0, "settings never open a port without a click");
    await button("play_panel_connect").click();
    await button("play_panel_disconnect").waitFor();
    const device = await page.evaluate(() => ({ options: window.wmPanel.options, commands: window.wmPanel.commands }));
    assert.deepEqual(device.options, { baudRate: 115200, dataBits: 8, stopBits: 1, parity: "none" });
    assert.deepEqual([device.commands.length, ...device.commands.slice(0, 3), ...device.commands.slice(-2)],
      [37, "{RSET}", "{HALT}", "{1Ar2}", "{1br2}", "{STAT}"]);
    await page.evaluate(() => window.wmPanel.send(4));
    const active = page.getByText("A8", { exact: true });
    await active.waitFor();
    await page.evaluate(() => window.wmPanel.send(0));
    await active.waitFor({ state: "hidden" });
    await button("play_back_lobby").click();
    await begin(page);
    await page.getByRole("status").filter({ hasText: label("play_saved") }).waitFor();
    const [first] = await records(page);
    assert.equal(first?.counts.miss, 0, "real judge must see both A8 serial presses without keyboard or pointer notes");
    assert.deepEqual(heat, [completedPlay]);
    await button("play_back_lobby").click();
    await page.evaluate(() => { window.wmAcceptance.hitNotes = false; });
    await begin(page);
    await page.evaluate(() => { window.wmPanel.send(4); window.wmPanel.lose(); });
    await button("play_resume").waitFor();
    await page.getByText(label("play_panel_lost_play"), { exact: true }).waitFor();
    assert.deepEqual(heat, [completedPlay], "the disconnected attempt cannot submit heat");
    assert.deepEqual(await records(page), [first], "the disconnected attempt does not save a score");
    await button("play_abandon").click();
    await button("play_settings_title").click();
    await button("play_panel_title").click();
    await button("play_panel_connect").click();
    await button("play_panel_disconnect").waitFor();
    await button("play_panel_disconnect").click();
    await button("play_panel_connect").waitFor();
    assert.equal(await page.evaluate(() => window.wmPanel.closed), 2, "loss and manual disconnect release the port");
  } finally {
    await context.close();
  }
  console.log("OK simulated WM hand console handshake, sensor test, two serial-judged notes, and disconnect pause");
}

async function acceptSet(browser, origin, errors, scores) {
  const heat = [];
  const context = await makeContext(browser, origin, () => version1, errors, { heat, scores });
  try {
    const page = await context.newPage();
    page.setDefaultTimeout(10000);
    await observeAudio(page);
    const button = key => page.getByRole("button", { name: label(key), exact: true });
    const pick = () => page.getByRole("radio", { checked: true });
    await page.goto(playPath);
    await button("play_set_add_current").click();
    await pick().focus();
    await page.keyboard.press("ArrowLeft");
    await page.waitForURL(`${chartPath}/play?difficulty=4`);
    await button("play_set_add_current").click();
    await button("play_set_start").click();
    await page.waitForURL(playPath);
    await page.getByText(label("play_set_ready"), { exact: true }).waitFor();
    await begin(page);
    await button("play_set_next").click();
    await page.waitForURL(`${chartPath}/play?difficulty=4`);
    await page.getByText(label("play_set_ready"), { exact: true }).waitFor();
    await begin(page);
    await page.getByText(label("play_set_completed"), { exact: true }).waitFor();
    assert.deepEqual(heat, [completedPlay, { ...completedPlay, difficulty: 4 }], "one ordinary play per uninterrupted set round");
  } finally {
    await context.close();
  }
  console.log("OK two-round song set progresses and totals locally on exact chart scopes");
}

async function acceptLocal(browser, origin, errors, scores) {
  const heat = [];
  const context = await makeContext(browser, origin, () => version1, errors, { heat, scores });
  try {
    const page = await context.newPage();
    page.setDefaultTimeout(9000);
    const button = key => page.getByRole("button", { name: label(key), exact: true });
    await observeAudio(page);
    await page.goto("/en/play");
    await page.getByRole("heading", { name: label("play_catalog_title"), exact: true }).waitFor();
    await page.getByText(title, { exact: true }).waitFor();
    await page.getByRole("link", { name: label("play_local_title"), exact: true }).click();
    await page.getByLabel(label("play_local_choose_files")).setInputFiles([
      { name: "maidata.txt", mimeType: "text/plain", buffer: Buffer.from(maidata) },
      { name: "track.flac", mimeType: "audio/flac", buffer: flac },
    ]);
    await button("play_local_save").click();
    await page.getByRole("button", { name: label("play_local_saved_open", { title }), exact: true }).waitFor();
    await page.reload();
    await page.getByRole("button", { name: label("play_local_saved_open", { title }), exact: true }).click();
    await page.getByRole("button", { name: /^Play Master/i }).click();
    await assertImmersive(page);
    await page.locator("summary").filter({ hasText: label("play_media_title") }).click();
    const popupPromise = page.waitForEvent("popup");
    await button("play_media_mirror_open").click();
    const popup = await popupPromise;
    await popup.locator("canvas").waitFor();
    await button("play_media_mirror_close").click();
    await button("play_media_record").click();
    await page.getByRole("status").filter({ hasText: label("play_media_recording") }).waitFor();
    await button("play_start").click();
    await page.waitForFunction(() => window.wmAcceptance.starts > 0);
    await page.getByRole("status").filter({ hasText: label("play_practice_result") }).waitFor();
    await page.getByRole("status").filter({ hasText: label("play_media_ready") }).waitFor();
    const downloaded = page.waitForEvent("download");
    await button("play_media_download").click();
    const file = await downloaded;
    assert.match(file.suggestedFilename(), /\.(webm|mp4)$/);
    assert.equal(await file.failure(), null);
    assert.deepEqual(heat, [], "local files must not report heat");
    assert.ok(await page.evaluate(async () => !(await indexedDB.databases()).some(db => db.name === "adxc-play-records")), "local playback must not create ranked history");
  } finally {
    await context.close();
  }
  console.log("OK browser catalogue, IndexedDB local library, private FLAC run, game-only audio recording/download and field mirror");
}

const temp = await mkdtemp(join(tmpdir(), "community-wm-browser-"));
let server, browser;
const errors = [];
try {
  // Compile from local catalogs, but keep all generated output and caches off the checkout.
  const project = join(temp, "project.inlang");
  const paraglide = join(temp, "paraglide");
  await mkdir(project);
  await cp(join(root, "project.inlang/settings.json"), join(project, "settings.json"));
  await cp(join(root, "messages"), join(temp, "messages"), { recursive: true });
  await symlink(join(root, "node_modules"), join(temp, "node_modules"), "dir");
  await compile({ project, outdir: paraglide, strategy: ["url", "baseLocale"], outputStructure: "message-modules" });

  const vite = { root, configFile: false, cacheDir: join(temp, "vite"), logLevel: "error" };
  const manifest = await createServer({
    ...vite, resolve: { alias: { "@": join(root, "src") } },
    server: { middlewareMode: true, ws: false }, optimizeDeps: { noDiscovery: true },
  });
  let entry, documentHeaders;
  try {
    const { default: routes } = await manifest.ssrLoadModule("/src/client/routes.ts");
    entry = browserEntry(routes.find(route => route.file === "routes/locale.tsx"));
    const { securityHeaders } = await manifest.ssrLoadModule("/src/server/middleware/security-headers.ts");
    const probe = new Hono().use("*", securityHeaders({ isProduction: true })).get("/", (c) => c.text("fixture"));
    const res = await probe.request("/");
    documentHeaders = { "Permissions-Policy": res.headers.get("permissions-policy") ?? "" };
  } finally {
    await manifest.close();
  }
  const outDir = join(temp, "dist");
  const htmlPath = join(root, "index.html");
  const entryPath = "/__wm-acceptance.mjs";
  await build({
    ...vite,
    resolve: {
      alias: { "@/paraglide": paraglide, "@": join(root, "src") },
      dedupe: ["react", "react-dom", "react-router", "@tanstack/react-query"],
    },
    build: { outDir, minify: false, rolldownOptions: { input: htmlPath } },
    plugins: [tailwindcss(), {
      name: "community-wm-fixture",
      resolveId(id) { if (id === htmlPath || id === entryPath) return id; },
      load(id) {
        if (id === entryPath) return entry;
        if (id === htmlPath) return `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover"><div id="root"></div><script type="module" src="${entryPath}"></script></html>`;
      },
    }],
  });
  server = await preview({ ...vite, build: { outDir }, preview: { host: "127.0.0.1", port: 0, headers: documentHeaders } });
  const { port } = server.httpServer.address();
  browser = await chromium.launch({ executablePath: process.env.ACCEPTANCE_CHROMIUM_PATH ?? "/usr/bin/chromium" });
  const origin = `http://127.0.0.1:${port}`;
  const scores = scoreFixture();
  await accept(browser, origin, errors, scores);
  assert.deepEqual(scores.writes, [], "guests never write to the score server");
  await acceptAccount(browser, origin, errors, scores);
  await acceptMobile(browser, origin, errors, scores);
  await acceptSerial(browser, origin, errors, scores);
  await acceptSet(browser, origin, errors, scores);
  await acceptLocal(browser, origin, errors, scores);
  assert.deepEqual(errors, [], "page errors or requests outside the fixture");
  console.log("PASS isolated Community WM browser acceptance");
} catch (error) {
  if (errors.length) console.error(errors.join("\n"));
  const pages = browser?.contexts().flatMap(context => context.pages()) ?? [];
  for (const page of pages) {
    const body = await page.locator("body").textContent({ timeout: 1000 }).catch(() => null);
    console.error(`Browser at ${page.url()}: ${(body ?? "<unavailable>").slice(0, 3000)}`);
  }
  throw error;
} finally {
  await browser?.close();
  await server?.close();
  await rm(temp, { recursive: true, force: true });
}
