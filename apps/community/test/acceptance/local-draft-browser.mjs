import assert from "node:assert/strict";
import { join } from "node:path";
import { chooseFiles, publishLocalChartDraft, saveLocalChartDraft } from "./browser-input.mjs";

// Check the actual workbench hit target. A stretched metric link once covered
// the toolbar without changing the visible layout at any breakpoint.
export async function exerciseStudioWorkbench(page, origin) {
  const button = name => page.getByRole("button", { name, exact: true });
  for (const [width, height] of [[1280, 844], [1024, 844], [430, 800], [390, 844], [320, 568]]) {
    await page.setViewportSize({ width, height });
    await page.goto(new URL("/me/workbench", origin).href, { waitUntil: "domcontentloaded" });
    await page.locator(".workspace-metrics").waitFor();
    await page.getByRole("link", { name: "在线写谱", exact: true }).click();
    await page.getByRole("heading", { name: "在线写谱", level: 1, exact: true }).waitFor();
    const source = page.getByRole("textbox", { name: "simai 源码" });
    const visible = control => control.evaluate(node => {
      const rect = node.getBoundingClientRect();
      return node.contains(document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2));
    });
    const stage = page.locator(".studio-player-stage");
    const side = page.getByRole("separator", { name: "调整编辑区和预览的宽度" });
    const grip = page.getByRole("separator", { name: "调整预览和编辑区的高度" });
    async function dragPreviewBy(divider, dx, dy) {
      const handle = await divider.boundingBox();
      const x = handle.x + handle.width / 2, y = handle.y + handle.height / 2;
      await page.mouse.move(x, y);
      await page.mouse.down();
      await page.mouse.move(x + dx, y + dy, { steps: 5 });
      await page.mouse.up();
    }
    await source.waitFor();
    assert.ok((await source.inputValue()).startsWith("(120){8}"), "start with the editable difficulty");
    await button("完整源码").click();
    assert.match(await source.inputValue(), /&inote_5=/);
    await button("完整源码").click();
    if (width < 768) {
      await button("圆盘").click();
      await page.locator(".simai-pad").waitFor();
      await stage.waitFor();
      assert.equal(await button("预览").getAttribute("aria-pressed"), "true");
      assert.equal(await grip.getAttribute("aria-orientation"), "horizontal");
      assert.ok(await visible(grip), "the phone grip must be hittable");
      if (width === 390) {
        const before = await stage.boundingBox();
        const portraitDefault = await grip.getAttribute("aria-valuenow");
        await dragPreviewBy(grip, 0, 84);
        const selected = await grip.getAttribute("aria-valuenow");
        const enlarged = await stage.boundingBox();
        assert.ok(Math.abs(enlarged.height - before.height - 84) < 2, "preview follows vertical drag");
        await page.reload({ waitUntil: "domcontentloaded" });
        await page.locator(".simai-modes button:last-child:enabled").waitFor();
        await button("圆盘").click();
        await page.locator(".simai-pad").waitFor();
        assert.equal(await grip.getAttribute("aria-valuenow"), selected);
        assert.ok(Math.abs((await stage.boundingBox()).height - enlarged.height) < 2);
        assert.ok(await visible(grip) && await visible(stage));

        // Wait for both the site navigation and the observed workspace to resize.
        const restored = (axis, value) => page.locator(
          `.simai-divider[aria-orientation="${axis}"][aria-valuenow="${value}"]`,
        ).waitFor();
        await page.setViewportSize({ width: height, height: width });
        await side.waitFor();
        assert.equal(await side.getAttribute("aria-orientation"), "vertical");
        assert.ok(await visible(side));
        const landscape = await stage.boundingBox();
        await dragPreviewBy(side, -48, 0);
        const wide = await stage.boundingBox();
        assert.ok(Math.abs(wide.width - landscape.width - 48) < 2, "dragging left enlarges the right preview");
        const share = await side.getAttribute("aria-valuenow");
        await page.reload({ waitUntil: "domcontentloaded" });
        await page.locator(".simai-modes button:last-child:enabled").waitFor();
        await button("圆盘").click();
        await page.locator(".simai-pad").waitFor();
        assert.equal(await side.getAttribute("aria-valuenow"), share);
        assert.ok(Math.abs((await stage.boundingBox()).width - wide.width) < 2);
        await page.setViewportSize({ width, height });
        await restored("horizontal", selected);
        await grip.press("Enter");
        await page.setViewportSize({ width: height, height: width });
        await restored("vertical", share);
        await side.press("Enter");
        assert.ok(Math.abs((await stage.boundingBox()).width - landscape.width) < 2);
        await page.setViewportSize({ width, height });
        await restored("horizontal", portraitDefault);
        assert.ok(Math.abs((await stage.boundingBox()).height - before.height) < 2, "reset to automatic height");
      }
      assert.ok(await page.locator(".simai-pad-stage").evaluate(node =>
        node.scrollWidth <= node.clientWidth + 2 && node.scrollHeight <= node.clientHeight + 2), "all lanes fit without scrolling");
      for (const key of await page.locator(".simai-pad > button").all()) {
        const box = await key.boundingBox();
        assert.ok(box.width >= 44 && box.height >= 44 && await visible(key), "pad key reachable beside live preview");
      }
      assert.equal(await button("圆盘").getAttribute("aria-pressed"), "true");
      await button("文件与设置").click();
      assert.equal(await button("用于投稿").isDisabled(), true);
      await button("关闭面板").click();
      await page.locator(".simai-sheet").waitFor({ state: "hidden" });
    } else {
      await source.waitFor();
      assert.equal(await button("用于投稿").isDisabled(), true);
      const split = page.getByRole("separator", { name: "调整编辑区和预览的宽度" });
      await split.press("ArrowRight");
      assert.ok(Number(await split.getAttribute("aria-valuenow")) > 50);
      await split.press("Enter");
      const code = await source.boundingBox(), preview = await stage.boundingBox();
      assert.ok(code.x + code.width < preview.x && preview.x + preview.width <= width, "two separate columns");
      assert.ok(code.y < height / 3 && code.height >= height / 2 && code.y + code.height <= height);
      assert.ok(preview.height >= 320 && preview.y < code.y + code.height / 2 && preview.y + preview.height <= height);
      assert.ok(Math.abs(preview.width - preview.height) < 1, "the entire square preview fits");
    }
    await button("网格打点").click();
    await button("Touch").click();
    const columns = page.locator(".simai-column");
    if (await columns.count() === 4) await page.locator(".simai-grid-controls button").nth(1).click();
    const lane = columns.last().getByRole("button").last();
    const { width: hitWidth, height: hitHeight } = await lane.boundingBox();
    assert.ok(hitWidth >= 44 && hitHeight >= 44);
    const top = await page.evaluate(() => scrollY);
    assert.equal(top, 0, "opening the grid should keep the player in view");
    assert.ok(await visible(stage), "grid and preview should be visible together");
    await lane.click();
    await page.locator(".simai-column button[data-mode='Touch']").waitFor();
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, "studio at " + width);
    assert.ok(await visible(button("撤销")), "undo should be directly reachable");
    await button("源码").click();
    assert.ok(await visible(stage), "source and preview should be visible together");
    if (width < 768) {
      await source.focus();
      const wave = page.locator(".studio-wave");
      const keyboard = (height, offsetTop = 0) => page.evaluate(view => {
        for (const [key, value] of Object.entries(view)) {
          Object.defineProperty(visualViewport, key, { configurable: true, value });
        }
        visualViewport.dispatchEvent(new Event("resize"));
        visualViewport.dispatchEvent(new Event("scroll"));
      }, { height, offsetTop });
      async function checkTyping() {
        await page.waitForFunction(() => {
          const rect = document.querySelector(".simai-studio").getBoundingClientRect();
          return Math.abs(rect.top - visualViewport.offsetTop) < 2 && Math.abs(rect.height - visualViewport.height) < 2;
        });
        for (const part of [stage, source, wave, button("从光标试听"), button("收起键盘")]) {
          assert.ok(await visible(part), "typing controls stay reachable");
          assert.ok(await part.evaluate(node => {
            const rect = node.getBoundingClientRect();
            const { offsetTop, height } = visualViewport;
            return rect.top >= offsetTop - 1 && rect.bottom <= offsetTop + height + 1 && rect.height >= 40;
          }), "preview, source, waveform and audition fit above the keyboard");
        }
        assert.ok(await source.evaluate(n => n === document.activeElement));
      }
      await keyboard(420);
      try {
        await page.locator('.simai-studio[data-keyboard="true"]').waitFor();
        await checkTyping();
        if (width === 390) {
          const selection = node => [document.activeElement === node, node.selectionStart, node.selectionEnd];
          const caret = await source.evaluate(selection);
          await keyboard(260, 55);
          await checkTyping();
          await keyboard(420);
          await checkTyping();
          const before = await stage.boundingBox();
          await dragPreviewBy(grip, 0, 44);
          assert.deepEqual(await source.evaluate(selection), caret, "resizing keeps focus and selection");
          assert.ok(Math.abs((await stage.boundingBox()).height - before.height - 44) < 2);
          async function landscapeKeyboard(w, h, available) {
            await page.setViewportSize({ width: w, height: h });
            await keyboard(available);
            await side.waitFor();
            await checkTyping();
            assert.ok(await visible(source) && await visible(button("撤销")));
            const play = await button("从光标试听").boundingBox();
            assert.ok(play.y + play.height <= available, "landscape controls fit above the keyboard");
          }
          await landscapeKeyboard(568, 320, 152);
          await landscapeKeyboard(667, 375, 280);
          await landscapeKeyboard(height, width, 190);
          const wide = await stage.boundingBox();
          await dragPreviewBy(side, 28, 0);
          assert.deepEqual(await source.evaluate(selection), caret, "landscape resizing keeps focus and selection");
          assert.ok(Math.abs(wide.width - (await stage.boundingBox()).width - 28) < 2);
          await page.evaluate(() => { delete visualViewport.height; });
          await page.setViewportSize({ width: 844, height: 180 });
          await checkTyping();
          await page.setViewportSize({ width, height });
          await keyboard(420);
          await grip.waitFor();
        }
        await button("从光标试听").click();
        await button("暂停").click();
        assert.ok(await source.evaluate(node => document.activeElement === node), "playback keeps keyboard and caret");
        await button("跟随播放定位谱文").click();
        await button("跟随播放定位谱文").click();
        assert.ok(await source.evaluate(node => document.activeElement === node), "timeline controls preserve keyboard focus");
        await button("收起键盘").click();
        await page.locator('.simai-studio[data-keyboard="false"]').waitFor();
        assert.ok(await source.evaluate(node => document.activeElement !== node), "explicit dismissal returns to the site layout");
      } finally {
        await page.evaluate(() => {
          delete visualViewport.height;
          delete visualViewport.offsetTop;
          visualViewport.dispatchEvent(new Event("resize"));
        });
      }
    }
    if (width === 390) await grip.press("Enter");
    assert.match(await source.inputValue(), /B8,/);
    await button("撤销").click();
    assert.doesNotMatch(await source.inputValue(), /B8,/);
    assert.equal(await page.evaluate(() => scrollY), top, "editor should stay put at " + width);
    // Undo reparses the document. Wait for the editor to enable the tool
    // before clicking so an automation retry cannot scroll the page.
    await page.locator(".simai-modes button:last-child:enabled").waitFor();
    await button("圆盘").click();
    await page.locator(".simai-pad > button").first().click();
    if (width < 768) {
      const pad = page.locator(".simai-pad");
      await button("预览").click();
      assert.ok(await stage.isHidden() && await pad.isVisible());
      await page.locator(".simai-play:enabled").waitFor();
      await button("从光标试听").click();
      await button("暂停").waitFor();
      assert.ok(await visible(stage) && await visible(pad), "audition should keep editing available");
      await page.locator(".simai-pad > button").last().click();
      assert.ok(await button("暂停").isVisible(), "editing should preserve playback");
      await button("暂停").click();
      await button("撤销").click();
      await button("放大预览").click();
      assert.ok(await pad.isHidden());
      assert.ok(await visible(button("继续编辑")), "return to editing should clear the site navigation");
      await button("继续编辑").click();
      assert.ok(await visible(stage) && await visible(pad));
      assert.equal(await button("圆盘").getAttribute("aria-pressed"), "true");
    }
    await button("撤销").click();
    if (width === 1280 || width === 390) {
      await button("源码").click();
      await button("试用示例").click();
      const wave = page.locator(".studio-wave");
      await page.waitForFunction(() => +document.querySelector(".studio-wave")?.dataset.peaks > 0);
      assert.ok(await visible(wave) && await visible(stage) && await visible(source));
      assert.equal(await wave.getAttribute("aria-valuenow"), "0");
      assert.equal(await button("跟随播放定位谱文").getAttribute("aria-pressed"), "true");
      await button("对音").click();
      const offset = page.getByRole("textbox", { name: "首拍偏移（毫秒）" });
      assert.equal(await offset.inputValue(), "250");
      await page.locator(".studio-fine").getByRole("button", { name: "+10 ms", exact: true }).click();
      await page.locator(".simai-play:enabled").waitFor();
      assert.equal(await offset.inputValue(), "260");
      assert.equal(await wave.getAttribute("aria-valuenow"), "0", "moving the notes keeps the current sample");
      await button("关闭面板").click();
      await button("完整源码").click();
      assert.match(await source.inputValue(), /&first=0\.26\n/);
      await button("完整源码").click();
      await wave.press("PageUp");
      const original = await source.inputValue();
      await source.focus();
      const caret = await source.evaluate(node => node.selectionStart);
      assert.equal(caret, original.indexOf("8,\n1/5"), "scrub to the nearest note");
      await page.keyboard.insertText("4/");
      assert.equal(await source.inputValue(), original.slice(0, caret) + "4/" + original.slice(caret));
      await button("撤销").click();
      await page.locator(".simai-play:enabled").waitFor();
      assert.equal(await source.inputValue(), original);
      await source.press("Control+Enter");
      await button("暂停").waitFor();
      await page.waitForFunction(from => document.querySelector(".simai-code textarea").selectionStart > from, caret);
      await button("跟随播放定位谱文").click();
      const held = await source.evaluate(node => node.selectionStart);
      const now = Number(await wave.getAttribute("aria-valuenow"));
      await page.waitForFunction(t => +document.querySelector(".studio-wave").getAttribute("aria-valuenow") > t + 550, now);
      await button("暂停").click();
      await source.focus();
      assert.equal(await source.evaluate(node => node.selectionStart), held);
      await button("停止并回到试听起点").click();
      assert.equal(await wave.getAttribute("aria-valuenow"), "3760");
    }
  }
}

/** Complete author writes run only in the disposable synthetic acceptance project. */
export async function exerciseLocalChartDrafts({ owner, other, anonymous, origin, step, zip, evidenceDirectory }) {
  const page = await other.newPage();
  const errors = [];
  const writes = [];
  page.on("pageerror", error => errors.push(error.message));
  page.on("request", request => {
    if (new URL(request.url()).pathname.startsWith("/api/v1/") && request.method() !== "GET") writes.push(request);
  });
  const url = path => new URL(path, origin).href;
  const get = async (context, path, status = 200) => {
    const response = await context.request.get(url(path));
    assert.equal(response.status(), status, path);
    return response.json();
  };
  const firstTitle = "Creator local first";
  const secondTitle = "Creator local updated";
  const archive = zip(firstTitle);
  const original = { title: firstTitle, name: "creator-local.zip", buffer: archive };
  let switchedContext;
  let firstChart;
  let publicChart;
  try {
    await step("author_batch_saves_file_bytes_locally_without_requests", async () => {
      await page.goto(url("/me/imports"));
      await chooseFiles(page.getByLabel("添加 ADX / ZIP（可多选）", { exact: true }), [
        { name: "creator-batch-a.zip", mimeType: "application/zip", buffer: archive },
        { name: "creator-batch-b.adx", mimeType: "application/zip", buffer: zip("Creator B") },
      ]);
      await page.getByLabel("谱面文件（必选）", { exact: true }).setInputFiles({
        name: "parts.txt", mimeType: "text/plain", buffer: Buffer.from("&title=Creator parts\n&inote_4=(120){4}1,3,E\n"),
      });
      await page.getByRole("button", { name: "添加这组零散文件", exact: true }).click();
      await page.getByText("chart.zip", { exact: true }).waitFor();
      await page.getByRole("button", { name: "保存到本机", exact: true }).click();
      await page.getByText("已保存到本机。", { exact: true }).waitFor();
      await page.reload();
      const row = page.getByRole("link", { name: "creator-batch-a", exact: true });
      await row.click();
      await page.getByText(/creator-batch-a\.zip/).waitFor();
      assert.equal(await page.getByRole("textbox", { name: "标题", exact: true }).inputValue(), "creator-batch-a");
      const actual = await page.evaluate(async () => {
        const open = indexedDB.open("adxc-author-drafts", 1);
        const db = await new Promise((resolve, reject) => { open.onsuccess = () => resolve(open.result); open.onerror = () => reject(open.error); });
        try {
          const query = db.transaction("drafts", "readonly").objectStore("drafts").getAll();
          const rows = await new Promise((resolve, reject) => { query.onsuccess = () => resolve(query.result); query.onerror = () => reject(query.error); });
          const file = rows.find(row => row.id === new URL(location.href).searchParams.get("draft")).file;
          return Array.from(new Uint8Array(await file.arrayBuffer()));
        } finally { db.close(); }
      });
      assert.deepEqual(Buffer.from(actual), archive);
      assert.equal(writes.length, 0);
    });
    await step("author_saved_files_are_account_scoped_in_one_browser", async () => {
      switchedContext = await other.browser().newContext();
      await switchedContext.addCookies(await other.cookies());
      const switched = await switchedContext.newPage();
      await switched.goto(url("/me/charts/new"));
      await saveLocalChartDraft(switched, original);
      await switchedContext.clearCookies();
      await switchedContext.addCookies(await owner.cookies());
      await switched.reload();
      await switched.getByText("这个浏览器找不到该账号下的草稿。", { exact: true }).waitFor();
      assert.equal(await switched.getByText(/creator-local\.zip/).count(), 0);
      await switchedContext.close();
      switchedContext = null;
    });
    await step("author_publish_lost_response_uses_one_chart_and_explicit_replay", async () => {
      await page.goto(url("/me/charts/new"));
      await saveLocalChartDraft(page, original);
      await page.reload();
      await page.getByText(/creator-local\.zip/).waitFor();
      const pattern = "**/api/v1/me/charts/publish";
      const loseResponse = async route => {
        const response = await route.fetch();
        assert.equal(response.status(), 201, await response.text());
        firstChart = await response.json();
        await route.abort("failed");
      };
      await page.route(pattern, loseResponse, { times: 1 });
      const before = writes.length;
      await page.getByRole("button", { name: "公开发布", exact: true }).click();
      await page.getByRole("alertdialog", { name: "确认发布", exact: true }).waitFor();
      assert.equal(writes.length, before, "Opening confirmation does not publish");
      await page.getByRole("alertdialog").getByRole("button", { name: "确认发布", exact: true }).click();
      await page.getByText("上次发布结果待确认。再次确认发布可按原内容重试。", { exact: true }).waitFor({ timeout: 120000 });
      await page.reload();
      await page.getByText("上次发布结果待确认。再次确认发布可按原内容重试。", { exact: true }).waitFor();
      assert.equal(writes.length, before + 1, "Reload does not replay the old request");
      assert.equal((await publishLocalChartDraft(page)).id, firstChart.id);
      assert.equal(writes.length, before + 2);
      await get(owner, `/api/v1/me/charts/${firstChart.id}`, 404);
      publicChart = await get(anonymous, `/api/v1/charts/${firstChart.publicId}`);
      assert.equal(publicChart.title, firstTitle);
    });
    await step("author_replaces_same_public_chart_without_version_history", async () => {
      await page.getByRole("link", { name: "编辑作品或替换谱面", exact: true }).click();
      await saveLocalChartDraft(page, { title: secondTitle, name: "creator-new.zip", buffer: zip(secondTitle, true) });
      assert.equal((await get(anonymous, `/api/v1/charts/${firstChart.publicId}`)).versionId, publicChart.versionId);
      const next = await publishLocalChartDraft(page);
      assert.equal(next.id, firstChart.id);
      assert.equal(next.publicId, firstChart.publicId);
      assert.ok(next.revision > firstChart.revision);
      const detail = await get(other, `/api/v1/me/charts/${next.id}`);
      assert.equal(detail.versions.length, 1);
      assert.notEqual(detail.versions[0].id, publicChart.versionId);
      assert.equal((await get(anonymous, `/api/v1/charts/${next.publicId}`)).title, secondTitle);
      assert.equal(writes.some(request => new URL(request.url()).pathname.startsWith("/api/v1/uploads")), false);
      if (evidenceDirectory) await page.screenshot({ path: join(evidenceDirectory, "author-publication.png"), fullPage: true });
    });
    for (const prefix of ["", "/en", "/ja"]) for (const path of ["/me/workbench", "/me/imports", "/me/charts/new"]) {
      await page.goto(url(prefix + path));
      await page.locator("main h1").waitFor();
      for (const width of [320, 390, 1280]) {
        await page.setViewportSize({ width, height: 900 });
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, `${prefix}${path} at ${width}px`);
      }
    }
    await step("author_studio_workbench_entry_and_grid", () => exerciseStudioWorkbench(page, origin));
    assert.deepEqual(errors, []);
  } catch (error) {
    if (evidenceDirectory) await page.screenshot({ path: join(evidenceDirectory, "author-failure.png"), fullPage: true, timeout: 5000 }).catch(() => {});
    throw error;
  } finally {
    await page.close();
    await switchedContext?.close();
  }
}
