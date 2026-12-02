import {exerciseMotionPlayer} from "./motion-browser.mjs";
import assert from "node:assert/strict";
import {join} from "node:path";
export async function exerciseContentUx({owner,anonymous,origin,step,evidenceDirectory}){
 const visitor=await anonymous.newPage(),member=await owner.newPage(),errors=[];for(const page of [visitor,member])page.on("pageerror",e=>errors.push(e.message));
 const url=path=>new URL(path,origin).href,read=async(ctx,path)=>{const r=await ctx.request.get(url(path));assert.equal(r.status(),200,path);return r.json();};
 const visit=async(page,path)=>{const r=await page.goto(url(path));assert.equal(r.status(),200,path);await page.locator("main h1").first().waitFor();};
 async function geometry(page){for(const width of [320,390,768,1280]){await page.setViewportSize({width,height:900});await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true,`content fits ${width}`);}}
 let chartId;
 try{
 await step("content_chart_difficulty_actions_and_sections",async()=>{
  const charts=await read(anonymous,"/api/v1/charts"),chart=charts.items.find(c=>c.summary.difficulties.some(d=>d.previewSupported));assert.ok(chart,"published synthetic chart");chartId=chart.publicId;
  await visit(visitor,`/charts/${chart.publicId}`);
  await geometry(visitor);
  const difficulties = visitor.locator("#chart-difficulties");
  const slot = chart.summary.difficulties.find(difficulty => difficulty.previewSupported);
  assert.equal(await difficulties.getByRole("button").count(), 0, "difficulty information stays read-only");
  await visitor.getByRole("link", { name: "预览谱面", exact: true }).click();
  const preview = visitor.locator("#chart-preview");
  const selector = preview.getByRole("combobox", { name: "难度", exact: true });
  assert.equal(await selector.count(), 1);
  await selector.selectOption(String(slot.difficulty));
  await preview.getByRole("button", { name: "加载预览", exact: true }).click();
  await preview.locator("canvas").waitFor();
  assert.equal(await selector.inputValue(), String(slot.difficulty));
  await preview.getByRole("button", { name: "播放", exact: true }).click({ trial: true, timeout: 30000 });
  await exerciseMotionPlayer({ page: visitor, preview });
  await preview.getByRole("button", { name: "关闭预览", exact: true }).click();
  await visitor.locator("#chart-information").scrollIntoViewIfNeeded();
  if (evidenceDirectory) await visitor.screenshot({ path: join(evidenceDirectory, "content-chart-detail-desktop.png"), fullPage: true });
  await visitor.setViewportSize({ width: 390, height: 900 });
  if (evidenceDirectory) await visitor.screenshot({ path: join(evidenceDirectory, "content-chart-detail-mobile.png"), fullPage: true });
 });
 await step("content_forum_filter_reading_and_editor",async()=>{
  const boards=(await read(anonymous,"/api/v1/discussions/boards")).items;assert.ok(boards.length);
  await visit(visitor,`/forum?q=Browser&sort=published&unanswered=true&chart=${chartId}`);await geometry(visitor);const nav=visitor.getByRole("navigation",{name:"浏览板块",exact:true}),board=nav.getByRole("link").last(),href=new URL(await board.getAttribute("href"),origin);for(const [key,value] of [["q","Browser"],["sort","published"],["unanswered","true"],["chart",chartId]])assert.equal(href.searchParams.get(key),value);assert.equal(href.searchParams.has("cursor"),false);await board.click();await visitor.waitForURL(u=>u.searchParams.has("board"));await visitor.getByRole("link",{name:"清除筛选",exact:true}).first().click();await visitor.waitForURL(u=>u.pathname==="/forum"&&!u.search);
  await visitor.getByText("更多筛选",{exact:true}).click();await visitor.getByRole("textbox",{name:"按谱面数字编号筛选",exact:true}).fill(chartId);await visitor.getByRole("button",{name:"应用",exact:true}).click();await visitor.waitForURL(u=>u.searchParams.get("chart")===chartId);
  const topics=await read(anonymous,"/api/v1/discussions/topics"),topic=[...topics.pinned,...topics.items].find(t=>t.state==="visible");assert.ok(topic,"existing synthetic visible topic");await visit(member,`/forum/${topic.publicId}`);await member.getByRole("article",{name:"主题正文",exact:true}).waitFor();await geometry(member);assert.equal(await member.getByRole("button",{name:"主题链接",exact:true}).count(),1);if(evidenceDirectory)await member.screenshot({path:join(evidenceDirectory,"content-forum-topic.png"),fullPage:true});
  await visit(member,"/forum/new");await member.getByRole("textbox",{name:"标题",exact:true}).fill("UI layout preview");await member.getByRole("textbox",{name:"正文",exact:true}).fill("## Readable preview\n\nDraft stays local.");await member.getByRole("button",{name:"预览正文",exact:true}).click();await member.getByRole("region",{name:"预览正文",exact:true}).waitFor();await geometry(member);if(evidenceDirectory)await member.screenshot({path:join(evidenceDirectory,"content-forum-editor-mobile.png"),fullPage:true});await member.getByRole("textbox",{name:"标题",exact:true}).fill("");await member.getByRole("textbox",{name:"正文",exact:true}).fill("");
 });
 await step("content_workbench_attention_versions_and_quota",async()=>{
  await visit(member,"/me/workbench");const page=await read(owner,"/api/v1/me/charts/workbench");assert.ok(page.items.length);const meter=member.getByRole("meter",{name:"存储用量",exact:true});assert.equal(Number(await meter.getAttribute("max")),Math.max(1,page.usage.quotaBytes));assert.equal(Number(await meter.getAttribute("value")),Math.min(Math.max(1,page.usage.quotaBytes),page.usage.usedBytes+page.usage.reservedBytes));assert.equal(await meter.evaluate(el=>el.max),Math.max(1,page.usage.quotaBytes));assert.equal(await meter.evaluate(el=>el.value),Math.min(Math.max(1,page.usage.quotaBytes),page.usage.usedBytes+page.usage.reservedBytes));await member.getByRole("region",{name:"需要关注",exact:true}).getByRole("link").nth(1).click();await member.waitForURL(u=>u.searchParams.get("warnings")==="1");await member.getByRole("link",{name:"清除筛选",exact:true}).first().click();await member.waitForURL(u=>u.pathname==="/me/workbench"&&!u.search);await geometry(member);const row=member.locator(".community-workbench-list > li").first();await row.getByRole("link",{name:"继续编辑",exact:true}).click({trial:true});for(const tail of ["/review","/compare","#publication"])assert.equal(await row.locator(`a[href$="${tail}"]`).count(),1);if(evidenceDirectory)await member.screenshot({path:join(evidenceDirectory,"content-workbench-desktop.png"),fullPage:true});await member.setViewportSize({width:390,height:900});if(evidenceDirectory)await member.screenshot({path:join(evidenceDirectory,"content-workbench-mobile.png"),fullPage:true});
 });assert.deepEqual(errors,[]);
 }catch(error){if(evidenceDirectory)await Promise.allSettled([visitor.screenshot({path:join(evidenceDirectory,"content-visitor-failure.png"),fullPage:true}),member.screenshot({path:join(evidenceDirectory,"content-member-failure.png"),fullPage:true})]);throw error;}
 finally{await Promise.allSettled([visitor.close(),member.close()]);}
}
