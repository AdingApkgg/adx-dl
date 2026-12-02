export async function enabled(input) { await input.waitFor(); await input.evaluate(el => new Promise((resolve, reject) => { const deadline = Date.now() + 30000; const check = () => { if (!el.matches(":disabled")) resolve(); else if (Date.now() > deadline) reject(Error("IMPORT_INITIALIZATION_TIMEOUT")); else setTimeout(check, 20); }; check(); })); }
export async function chooseFiles(input, files) { await enabled(input); await input.setInputFiles(files); }

export async function openChartPublicationReview(page) {
  const publication = page.getByRole("region", { name: "公开发布", exact: true });
  await publication.getByRole("button", { name: /^检查并(?:发布|更新)$/ }).click();
  return publication;
}

export async function saveLocalChartDraft(page, { title, name, buffer, alias }) {
  await chooseFiles(page.getByLabel("选择 ADX / ZIP", { exact: true }), { name, mimeType: "application/zip", buffer });
  await page.getByRole("textbox", { name: "标题", exact: true }).fill(title);
  if (alias) await page.getByRole("textbox", { name: "别名", exact: true }).fill(alias);
  await page.getByRole("button", { name: "保存到本机", exact: true }).click();
  await page.waitForURL(url => Boolean(url.searchParams.get("draft")));
  await page.getByText("已保存到本机。", { exact: true }).waitFor();
}

export async function confirmLocalChartPublication(page) {
  await page.getByRole("button", { name: "公开发布", exact: true }).click();
  await page.getByRole("alertdialog", { name: "确认发布", exact: true }).getByRole("button", { name: "确认发布", exact: true }).click();
}

export async function publishLocalChartDraft(page) {
  const response = page.waitForResponse(response => new URL(response.url()).pathname === "/api/v1/me/charts/publish" && response.request().method() === "POST", { timeout: 120000 });
  await confirmLocalChartPublication(page);
  const result = await response;
  if (!result.ok()) throw Error(`Chart publication ${result.status()}: ${await result.text()}`);
  const chart = await result.json();
  await page.waitForURL(url => url.pathname === `/me/charts/${chart.id}`);
  return chart;
}
