import {expect,test} from 'bun:test';
import { unzipSync } from 'fflate';
import { buildChartAdx } from './chart-export';
import {fetchOriginal,fetchScatterZip,downloadPlan,reauthorize} from './transfer';
import {downloadArchiveSize,downloadPlanItem,publicB2FileUrl,publicB2ZipUrl} from '@/shared/downloads';
const version='12345678-1234-4234-8234-123456789abc',item={publicId:'1',versionId:version,size:3,sha256:'a'.repeat(64),url:`/api/v1/charts/1/download?expectedVersion=${version}`};
const bytes=()=>new Response(new Uint8Array([1,2,3]),{headers:{'content-length':'3'}});
test('fixed-version transfers reject unavailable, changed and truncated bytes without retries',async()=>{for(const status of [403,404,410,409]){let calls=0;await expect(fetchOriginal(item,{signal:new AbortController().signal,fetcher:(async()=>{calls++;return new Response(null,{status});}) as unknown as typeof fetch})).rejects.toMatchObject({code:status===409?'changed':'unavailable'});expect(calls).toBe(1);}await expect(fetchOriginal(item,{signal:new AbortController().signal,fetcher:(async()=>new Response(new Uint8Array([1,2]))) as unknown as typeof fetch})).rejects.toMatchObject({code:'corrupt'});});
test('transient retries honor Retry-After and are bounded to three retries',async()=>{let calls=0;const delays:number[]=[];await expect(fetchOriginal(item,{signal:new AbortController().signal,fetcher:(async()=>{calls++;return new Response(null,{status:429,headers:{'retry-after':'2'}});}) as unknown as typeof fetch,delay:async ms=>{delays.push(ms);}})).rejects.toMatchObject({code:'failed'});expect(calls).toBe(4);expect(delays).toEqual([2000,2000,2000]);calls=0;const blob=await fetchOriginal(item,{signal:new AbortController().signal,fetcher:(async()=>++calls===1?new Response(null,{status:503}):bytes()) as unknown as typeof fetch,delay:async()=>{}});expect(new Uint8Array(await blob.arrayBuffer())).toEqual(new Uint8Array([1,2,3]));});
test('local checkpoint permission is rechecked against version and checksum',async()=>{const fetcher=(async()=>Response.json({items:[{...item,versionId:'22345678-1234-4234-8234-123456789abc',url:'/api/v1/charts/1/download?expectedVersion=22345678-1234-4234-8234-123456789abc'}]})) as unknown as typeof fetch;await expect(reauthorize([item],undefined,fetcher)).rejects.toMatchObject({code:'changed'});await expect(downloadPlan(['1'],undefined,(async()=>Response.json({items:[{...item,url:'https://invalid.example/secret'}]})) as unknown as typeof fetch)).rejects.toThrow();});
test('cancellation never treats a partial transfer as a completed original',async()=>{const controller=new AbortController();controller.abort();let calls=0;await expect(fetchOriginal(item,{signal:controller.signal,fetcher:(async()=>{calls++;return bytes();}) as unknown as typeof fetch})).rejects.toThrow();expect(calls).toBe(0);});

test('download plans back off on 429 and stop after at most three retries',async()=>{let calls=0;const delays:number[]=[];const plan=await downloadPlan(['1'],new AbortController().signal,(async()=>++calls===1?new Response(null,{status:429,headers:{'retry-after':'3'}}):Response.json({items:[item]})) as unknown as typeof fetch,async ms=>{delays.push(ms);});expect(plan.items).toEqual([item]);expect(delays).toEqual([3000]);calls=0;await expect(downloadPlan(['1'],undefined,(async()=>{calls++;return new Response(null,{status:503});}) as unknown as typeof fetch,async()=>{})).rejects.toMatchObject({code:'failed'});expect(calls).toBe(4);});

test("B2 downloads use the matching public digest and fall back without forwarding credentials", async () => {
 const cdnUrl = publicB2ZipUrl(item.sha256);
 const cdnItem = { ...item, cdnUrl };
 const requests: Array<[string, RequestCredentials | undefined]> = [];
 const fetcher = (async (url: string, init?: RequestInit) => {
  requests.push([url, init?.credentials]);
  return url === cdnUrl ? new Response(null, { status: 503 }) : new Response("zip");
 }) as unknown as typeof fetch;
 expect(await (await fetchOriginal(cdnItem, { signal: new AbortController().signal, fetcher })).text()).toBe("zip");
 expect(requests).toEqual([[cdnUrl, "omit"], [item.url, "same-origin"]]);
 expect(downloadPlanItem.safeParse({ ...cdnItem, cdnUrl: publicB2ZipUrl("b".repeat(64)) }).success).toBe(false);
 expect(downloadPlanItem.safeParse({ ...cdnItem, cdnUrl: `https://elsewhere.invalid/${item.sha256}.zip` }).success).toBe(false);
});

test("a successful B2 transfer does not fetch the original from the community server", async () => {
 const cdnUrl = publicB2ZipUrl(item.sha256);
 const fetcher = (async (url: string) => {
  expect(url).toBe(cdnUrl);
  return new Response("zip");
 }) as unknown as typeof fetch;
 const blob = await fetchOriginal({ ...item, cdnUrl }, { signal: new AbortController().signal, fetcher });
 expect(await blob.text()).toBe("zip");
});

const contentsSha256 = "039058c6f2c0cb492c533b0a4d14ef77cc0f78abccced5287d84a1a2011cfb81";
const emptySha256 = "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855";
const loose = { path: "譜面/maidata.txt", size: 3, sha256: contentsSha256, url: publicB2FileUrl(contentsSha256, "txt") };
const empty = { path: "譜面/empty.txt", size: 0, sha256: emptySha256, url: null };
const scatter = { ...item, files: [loose, empty, { ...loose, path: "譜面/readme.txt", url: publicB2FileUrl(contentsSha256, "bin") }] };

test("CAS ZIP preserves ordered Unicode paths and empty files, fetching duplicate content only once", async () => {
 const requests: { url: string; credentials?: string; redirect?: string }[] = [];
 const fetcher = (async (url: string, options?: RequestInit) => {
  requests.push({ url, credentials: options?.credentials, redirect: options?.redirect });
  return bytes();
 }) as unknown as typeof fetch;
 const archive = await fetchScatterZip(scatter, { signal: new AbortController().signal, fetcher });
 const files = unzipSync(new Uint8Array(await archive.arrayBuffer()));
 expect(Object.keys(files)).toEqual(scatter.files.map(file => file.path));
 expect(files[loose.path]).toEqual(new Uint8Array([1, 2, 3]));
 expect(files[empty.path]).toEqual(new Uint8Array());
 expect(files["譜面/readme.txt"]).toEqual(files[loose.path]);
 expect(archive.size).toBe(downloadArchiveSize(scatter));
 expect(requests).toEqual([{ url: loose.url, credentials: "omit", redirect: "error" }]);
});

test("wrong-sized or wrong-digest CAS bytes never become a ZIP or use the archived source endpoint", async () => {
 for (const invalid of [new Uint8Array([1, 2]), new Uint8Array([3, 2, 1]), new Uint8Array([1, 2, 3, 4])]) {
  const requests: string[] = [];
  const fetcher = (async (url: string) => { requests.push(url); return new Response(invalid); }) as unknown as typeof fetch;
  await expect(fetchScatterZip(scatter, { signal: new AbortController().signal, fetcher })).rejects.toMatchObject({ code: "corrupt" });
  expect(requests).toEqual([loose.url]);
 }
});

test("CAS plans only accept exact object URLs and safe distinct archive paths", () => {
 for (const bad of [
  { ...loose, url: `${loose.url}?download=1` },
  { ...loose, url: publicB2ZipUrl(loose.sha256) },
  { ...loose, url: publicB2FileUrl("b".repeat(64), "txt") },
  { ...loose, path: "../maidata.txt" },
  { ...loose, path: loose.path.toUpperCase() },
  { ...loose, path: `${loose.path}/readme.txt` },
  { ...empty, sha256: loose.sha256 },
 ]) expect(downloadPlanItem.safeParse({ ...scatter, files: [loose, bad] }).success).toBe(false);
});

test("a legacy plan can adopt CAS for an unchanged version, but a CAS manifest is immutable after queueing", async () => {
 const withFiles = (async () => Response.json({ items: [scatter] })) as unknown as typeof fetch;
 const permuted = (async () => Response.json({ items: [{ ...scatter, files: [...scatter.files].reverse() }] })) as unknown as typeof fetch;
 const withoutFiles = (async () => Response.json({ items: [item] })) as unknown as typeof fetch;
 expect((await reauthorize([item], undefined, withFiles)).items).toEqual([scatter]);
 await expect(reauthorize([scatter], undefined, permuted)).rejects.toMatchObject({ code: "changed" });
 await expect(reauthorize([scatter], undefined, withoutFiles)).rejects.toMatchObject({ code: "changed" });
});

test("the browser-generated ZIP can be exported using the existing ADX layout", async () => {
 const fetcher = (async () => bytes()) as unknown as typeof fetch;
 const archive = await fetchScatterZip(scatter, { signal: new AbortController().signal, fetcher });
 const adx = await buildChartAdx(archive, "My Chart");
 const files = unzipSync(new Uint8Array(await adx.arrayBuffer()));
 expect(Object.keys(files)).toEqual(["My Chart/maidata.txt", "My Chart/empty.txt", "My Chart/readme.txt"]);
 expect(files["My Chart/maidata.txt"]).toEqual(new Uint8Array([1, 2, 3]));
});

test("CAS validation uses decoded payload length when the CDN compresses the HTTP response", async () => {
 const fetcher = (async () => new Response(new Uint8Array([1, 2, 3]), {
  headers: { "content-encoding": "br", "content-length": "8" },
 })) as unknown as typeof fetch;
 const archive = await fetchScatterZip({ ...scatter, files: [loose] }, { signal: new AbortController().signal, fetcher });
 expect(unzipSync(new Uint8Array(await archive.arrayBuffer()))[loose.path]).toEqual(new Uint8Array([1, 2, 3]));
});
