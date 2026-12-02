import {expect,test} from 'bun:test';
import {fetchOriginal,downloadPlan,reauthorize} from './transfer';
import {downloadPlanItem,publicB2ZipUrl} from '@/shared/downloads';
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
