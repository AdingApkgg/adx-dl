import {chooseFiles,openChartPublicationReview} from "./browser-input.mjs";
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {join} from 'node:path';
/** Disposable real Chromium journey. Writes use visible controls; byte checks read the actual saved files. */
export async function exerciseLibrary({owner,other,anonymous,origin,step,zip,evidenceDirectory}){
 const writer=await owner.newPage(),reader=await other.newPage(),errors=[];let switcher;for(const p of [writer,reader])p.on('pageerror',e=>errors.push(e.message));const url=p=>new URL(p,origin).href;
 const get=async(context,path)=>{const r=await context.request.get(url(path),{maxRetries:1});assert.equal(r.status(),200,path);return r.json();};
 const mutate=async(page,path,method,action)=>{const [r]=await Promise.all([page.waitForResponse(r=>new URL(r.url()).pathname===path&&r.request().method()===method,{timeout:60000}),action()]);assert.ok(r.ok(),`${method} ${path}: ${r.status()}`);return r.json();};
 const original=zip('Library browser original');let chart,list,copied;
 async function downloadGeometry(){for(const width of [320,390,768,1280]){await reader.setViewportSize({width,height:844});assert.equal(await reader.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true,`populated downloads ${width}`);}await reader.setViewportSize({width:1280,height:900});}
 async function readyQueue(page){
  await page.getByRole('link',{name:'查看下载队列',exact:true}).click();
  await page.waitForURL(u=>u.pathname==='/downloads');
  await page.getByText('已校验，等待保存',{exact:false}).waitFor({timeout:60000});
 }
 async function enqueue(page){
  const single = /^\/charts\//.test(new URL(page.url()).pathname);
  if (single) await page.getByRole('button',{name:'下载谱面',exact:true}).click();
  else {
   await page.getByRole('button',{name:'加入下载队列',exact:true}).click();
   await page.getByRole('button',{name:'确认加入并开始',exact:true}).click();
  }
  await readyQueue(page);
 }
 try{
 await step('library_private_editor_explicit_publication_and_copy',async()=>{
  await writer.goto(url('/me/charts/new'));await chooseFiles(writer.getByLabel("选择 ADX / ZIP",{exact:true}),{name:'library.zip',mimeType:'application/zip',buffer:original});await writer.getByRole('button',{name:'保存私有草稿',exact:true}).waitFor({timeout:90000});const draft=await mutate(writer,'/api/v1/me/charts','POST',()=>writer.getByRole('button',{name:'保存私有草稿',exact:true}).click());await (await openChartPublicationReview(writer)).getByRole('combobox',{name:/公开版本/}).selectOption(draft.currentVersionId);chart=await mutate(writer,`/api/v1/me/charts/${draft.id}/publication`,'PUT',()=>writer.getByRole('button',{name:'确认发布',exact:true}).click());
  await writer.goto(url('/me/lists/new'));await writer.getByLabel('谱单名称',{exact:true}).fill('Browser public library');await writer.getByLabel('简介',{exact:true}).fill('Explicit public snapshot');await writer.getByLabel('添加谱面编号',{exact:true}).fill(chart.publicId);await writer.getByRole('button',{name:'加入谱单',exact:true}).click();
  const saved=writer.waitForResponse(r=>/\/api\/v1\/me\/lists\/[a-f0-9-]+$/.test(new URL(r.url()).pathname)&&r.request().method()==='PUT');await writer.getByRole('button',{name:'保存私人草稿',exact:true}).click();const response=await saved;assert.equal(response.status(),200);list=await response.json();await writer.waitForURL(u=>u.pathname===`/me/lists/${list.id}`);assert.equal((await anonymous.request.get(url(`/api/v1/me/lists/${list.id}`))).status(),401);assert.equal((await other.request.get(url(`/api/v1/me/lists/${list.id}`))).status(),404);assert.equal((await get(anonymous,'/api/v1/lists')).items.some(i=>i.name===list.name),false);
  await writer.getByRole('button',{name:'预览并发布',exact:true}).click();list=await mutate(writer,`/api/v1/me/lists/${list.id}/publish`,'POST',()=>writer.getByRole('button',{name:'确认发布公开版本',exact:true}).click());assert.match(list.publicId,/^[1-9][0-9]*$/);await reader.goto(url(`/lists/${list.publicId}`));await reader.getByRole('heading',{level:1,name:'Browser public library',exact:true}).waitFor();await reader.getByRole('button',{name:'复制为我的私人谱单',exact:true}).click();await reader.getByText('本次可复制 1 首，另有 0 首不可用，将不复制。',{exact:true}).waitFor();copied=await mutate(reader,`/api/v1/lists/${list.publicId}/copy`,'POST',()=>reader.getByRole('button',{name:'确认复制可用条目',exact:true}).click());assert.equal(copied.publication,null);await reader.waitForURL(u=>u.pathname===`/me/lists/${copied.id}`);
  await writer.getByLabel('谱单名称',{exact:true}).fill('Private edit only');list=await mutate(writer,`/api/v1/me/lists/${list.id}`,'PUT',()=>writer.getByRole('button',{name:'保存私人草稿',exact:true}).click());assert.equal((await get(anonymous,`/api/v1/lists/${list.publicId}`)).name,'Browser public library');
 });
 await step('library_ux_filters_editor_and_responsive_layout',async()=>{
  const published=await get(anonymous,`/api/v1/lists/${list.publicId}`);
  await reader.goto(url(`/lists?q=Browser&author=${published.author.publicId}`));
  assert.equal(await reader.getByRole('searchbox',{name:'搜索谱单',exact:true}).inputValue(),'Browser');
  assert.equal(await reader.getByRole('textbox',{name:'谱单创建者编号',exact:true}).inputValue(),published.author.publicId);
  await reader.getByRole('button',{name:'搜索',exact:true}).click();await reader.waitForURL(u=>u.searchParams.get('q')==='Browser'&&u.searchParams.get('author')===published.author.publicId&&!u.searchParams.has('cursor'));
  await reader.getByRole('link',{name:'清除筛选',exact:true}).click();await reader.waitForURL(u=>u.pathname==='/lists'&&!u.search);
  await reader.goto(url(`/lists/${list.publicId}`));await reader.getByRole('region',{name:'谱单内容',exact:true}).waitFor();
  const geometry=async page=>{for(const width of [320,390,768,1280]){await page.setViewportSize({width,height:900});assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true,`library layout ${width}`);}};
  await geometry(reader);if(evidenceDirectory)await reader.screenshot({path:join(evidenceDirectory,'library-ux-public-desktop.png'),fullPage:true});
  await reader.setViewportSize({width:390,height:844});await reader.evaluate(()=>scrollTo(0,0));if(evidenceDirectory)await reader.screenshot({path:join(evidenceDirectory,'library-ux-public-mobile.png'),fullPage:true});
  await writer.getByRole('complementary',{name:'保存与发布',exact:true}).waitFor();
  const number=writer.getByRole('textbox',{name:'添加谱面编号',exact:true});await number.fill('0');await writer.getByRole('button',{name:'加入谱单',exact:true}).click();await writer.getByRole('alert').filter({hasText:'请输入有效的正整数谱面编号'}).waitFor();
  await number.fill(chart.publicId);await writer.getByRole('button',{name:'加入谱单',exact:true}).click();await writer.getByRole('alert').filter({hasText:`谱面 #${chart.publicId} 已在当前谱单中。`}).waitFor();await number.fill('');
  await geometry(writer);await writer.evaluate(()=>scrollTo(0,0));if(evidenceDirectory)await writer.screenshot({path:join(evidenceDirectory,'library-ux-editor-desktop.png'),fullPage:true});
  await writer.setViewportSize({width:390,height:844});await writer.getByRole('navigation',{name:'本页导航',exact:true}).getByRole('link',{name:'保存与发布',exact:true}).click();await writer.getByRole('button',{name:'保存私人草稿',exact:true}).click({trial:true});if(evidenceDirectory)await writer.screenshot({path:join(evidenceDirectory,'library-ux-editor-mobile.png'),fullPage:true});
  await writer.setViewportSize({width:1280,height:900});await reader.setViewportSize({width:1280,height:900});
 });
 await step('library_download_checkpoints_original_bytes_and_store_collection',async()=>{
  await reader.goto(url(`/charts/${chart.publicId}`));
  await reader.getByRole('button',{name:/^保存格式 · /}).click();
  await reader.getByRole('combobox',{name:'保存格式',exact:true}).selectOption('zip');
  await reader.getByRole('button',{name:'下载谱面',exact:true}).click();
  const save = reader.getByRole('button',{name:'保存原始 ZIP',exact:true});
  await save.waitFor({timeout:60000});
  const [inlineDownload] = await Promise.all([reader.waitForEvent('download'),save.click()]);
  assert.deepEqual(await readFile(await inlineDownload.path()),original);
  assert.equal(new URL(reader.url()).pathname,`/charts/${chart.publicId}`);
  await reader.getByText('已请求浏览器保存',{exact:true}).waitFor();
  await enqueue(reader);await reader.reload();await reader.getByRole('button',{name:'继续／重试',exact:true}).click();await reader.getByText('已校验，等待保存',{exact:false}).waitFor({timeout:60000});await downloadGeometry();const [download]=await Promise.all([reader.waitForEvent('download'),reader.getByRole('button',{name:'保存原始 ZIP',exact:true}).click()]);assert.deepEqual(await readFile(await download.path()),original);await reader.getByRole('heading',{name:'最近下载',exact:true}).waitFor();
  await reader.goto(url(`/lists/${list.publicId}`));await reader.getByRole('checkbox',{name:`选择谱面 #${chart.publicId}`,exact:true}).check();await enqueue(reader);const [collection]=await Promise.all([reader.waitForEvent('download'),reader.getByRole('button',{name:'保存 ZIP 集合包',exact:true}).click()]);const bytes=await readFile(await collection.path()),entries=new Map();let offset=0;while(bytes.readUInt32LE(offset)===0x04034b50){assert.equal(bytes.readUInt16LE(offset+8),0);const size=bytes.readUInt32LE(offset+18),nameLength=bytes.readUInt16LE(offset+26),extraLength=bytes.readUInt16LE(offset+28),name=bytes.subarray(offset+30,offset+30+nameLength).toString(),start=offset+30+nameLength+extraLength;entries.set(name,bytes.subarray(start,start+size));offset=start+size;}assert.deepEqual(entries.get(`${chart.publicId}/original.zip`),original);const manifest=JSON.parse(entries.get('manifest.json').toString());assert.equal(manifest.items[0].publicId,chart.publicId);assert.equal(manifest.items[0].versionId,chart.publication.versionId);assert.equal(manifest.items[0].page,`/charts/${chart.publicId}`);assert.deepEqual(Object.keys(manifest.items[0]).sort(),['page','path','publicId','sha256','size','versionId']);
  for(const width of [320,390,768,1280]){await reader.setViewportSize({width,height:844});assert.equal(await reader.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);}await reader.setViewportSize({width:1280,height:900});await reader.getByRole('region',{name:'当前队列',exact:true}).waitFor();await reader.getByRole('region',{name:'最近下载',exact:true}).waitFor();assert.equal(await reader.locator('.community-download-dock').count(),0);assert.equal(await reader.locator('.community-selection-bar').count(),0,'download page hides unrelated selection actions');await reader.locator('#download-help > summary').click();await reader.getByText('ZIP 集合包包含各首的原始 ZIP 和清单。请先解压外层，再逐个导入；它不是一份可直接导入的 ADX 谱包。',{exact:true}).waitFor();if(evidenceDirectory)await reader.screenshot({path:join(evidenceDirectory,'library-downloads.png'),fullPage:true});await reader.setViewportSize({width:390,height:844});await reader.evaluate(()=>scrollTo(0,0));if(evidenceDirectory)await reader.screenshot({path:join(evidenceDirectory,'library-ux-downloads-mobile.png'),fullPage:true});await reader.setViewportSize({width:1280,height:900});
 });
 await step('library_scope_switch_public_controls_and_download_revocation',async()=>{
  switcher=await other.browser().newContext();
  await switcher.addCookies(await other.cookies());
  const switched=await switcher.newPage();
  await switched.goto(url(`/charts/${chart.publicId}`));
  await enqueue(switched);
  assert.equal((await get(switcher,'/api/v1/me')).id,(await get(other,'/api/v1/me')).id);
  await switcher.clearCookies();
  await switcher.addCookies(await owner.cookies());
  assert.equal((await get(switcher,'/api/v1/me')).id,(await get(owner,'/api/v1/me')).id);
  await switched.reload();
  await switched.getByRole('region',{name:'当前队列',exact:true}).getByText('还没有下载任务。',{exact:true}).waitFor();
  await switcher.close();
  switcher=null;
  await writer.getByRole('button',{name:'预览并发布',exact:true}).click();list=await mutate(writer,`/api/v1/me/lists/${list.id}/publish`,'POST',()=>writer.getByRole('button',{name:'确认发布公开版本',exact:true}).click());assert.equal((await get(anonymous,`/api/v1/lists/${list.publicId}`)).name,'Private edit only');assert.equal((await get(other,`/api/v1/me/lists/${copied.id}`)).name,'Browser public library');
  await reader.goto(url(`/lists/${list.publicId}`));await reader.getByRole('button',{name:'举报谱单',exact:true}).click();await reader.getByLabel('情况说明（必填，最多 500 字）',{exact:true}).fill('Isolated list report');const report=await mutate(reader,`/api/v1/lists/${list.publicId}/reports`,'POST',()=>reader.getByRole('button',{name:'提交举报',exact:true}).click());assert.equal(report.publicId,list.publicId);
  await writer.goto(url('/dash/lists'));const row=writer.getByRole('article').filter({has:writer.getByRole('heading',{name:`#${list.publicId} · Private edit only`,exact:true})});await row.getByLabel('处理原因（会告知谱单创建者）',{exact:true}).fill('Isolated library moderation');await mutate(writer,`/api/v1/dash/lists/${list.id}/moderation`,'POST',()=>row.getByRole('button',{name:'下架公开谱单',exact:true}).click());assert.equal((await anonymous.request.get(url(`/api/v1/lists/${list.publicId}`))).status(),404);await row.getByLabel('处理原因（会告知谱单创建者）',{exact:true}).fill('Reviewed current list publication');await mutate(writer,`/api/v1/dash/lists/${list.id}/moderation`,'POST',()=>row.getByRole('button',{name:'恢复已审核公开版本',exact:true}).click());assert.equal((await anonymous.request.get(url(`/api/v1/lists/${list.publicId}`))).status(),200);
  await writer.goto(url(`/me/lists/${list.id}`));await mutate(writer,`/api/v1/me/lists/${list.id}/withdraw`,'POST',()=>writer.getByRole('button',{name:'撤回公开谱单',exact:true}).click());assert.equal((await anonymous.request.get(url(`/api/v1/lists/${list.publicId}`))).status(),404);
  // Withdrawing a curator's list does not revoke somebody else's still-public chart.
  await reader.goto(url(`/charts/${chart.publicId}`));await enqueue(reader);await writer.goto(url(`/me/charts/${chart.id}`));await mutate(writer,`/api/v1/me/charts/${chart.id}/publication`,'DELETE',async()=>{await writer.getByRole('button',{name:'撤回公开',exact:true}).click();await writer.getByRole('button',{name:'确认撤回',exact:true}).click();});let downloads=0;const listener=()=>downloads++;reader.on('download',listener);await reader.getByRole('button',{name:'保存原始 ZIP',exact:true}).click();await reader.getByRole('alert').waitFor();await downloadGeometry();assert.equal(downloads,0);reader.off('download',listener);await reader.getByRole('button',{name:'清空本机任务与历史',exact:true}).click();await downloadGeometry();await reader.getByRole('button',{name:'确认清空本机记录',exact:true}).click();await reader.getByText('还没有下载任务。',{exact:true}).waitFor();
  for(const prefix of ['/en','/ja']){await reader.goto(url(`${prefix}/lists`));await reader.locator('main h1').waitFor();await reader.goto(url(`${prefix}/downloads`));await reader.locator('main h1').waitFor();}assert.equal(errors.length,0,'library pages must have no runtime errors');
 });
 }catch(error){if(evidenceDirectory){await writer.screenshot({path:join(evidenceDirectory,'library-writer-failure.png'),fullPage:true,timeout:5000}).catch(()=>{});await reader.screenshot({path:join(evidenceDirectory,'library-reader-failure.png'),fullPage:true,timeout:5000}).catch(()=>{});}throw error;}finally{await Promise.allSettled([writer.close(),reader.close(),switcher?.close()]);}
}
