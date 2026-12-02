import {afterEach,beforeEach,expect,test,vi} from 'vitest';
import {waitFor} from '@testing-library/react';
import { unzipSync } from 'fflate';
import { publicB2FileUrl } from '@/shared/downloads';
import type {DownloadPlanItem} from '@/shared/downloads';
const fixture=vi.hoisted(()=>({persistent:true,leaseValid:true,items:[] as any[],files:new Map<string,{blob:Blob;sha256:string}>(),jobs:new Map<string,any>(),identity:{scope:'a',epoch:'epoch'}}));
vi.mock('@/client/downloads/persistence',()=>({
 fileKey:(scope:string,item:any)=>`${scope}/${item.publicId}`,
 activateDownloadScope:vi.fn(async(scope:string)=>{if(!fixture.persistent)throw Error('PERSISTENCE');return {...fixture.identity,scope,changed:false};}),
 loadDownloadState:async()=>({jobs:[],history:[]}),downloadCacheIndex:async()=>[...fixture.files].map(([key,archive])=>({key,size:archive.blob.size})),
 saveDownloadJob:async(_scope:any,job:any)=>{fixture.jobs.set(job.id,job);},putDownloadFile:async(_scope:any,item:any,archive:{blob:Blob;sha256:string})=>{fixture.files.set(`a/${item.publicId}`,archive);},discardDownloadFile:async(_scope:any,key:string)=>{fixture.files.delete(key);},getDownloadFile:async(_scope:any,item:any)=>fixture.files.get(`a/${item.publicId}`)??null,
 forgetDownloadJob:async(_scope:any,job:any,retain=false)=>{fixture.jobs.delete(job.id);if(!retain)for(const item of job.items)fixture.files.delete(`a/${item.publicId}`);},releaseDownloadFiles:async(_scope:any,job:any)=>{for(const item of job.items)fixture.files.delete(`a/${item.publicId}`);},addDownloadHistory:async()=>{},
 executorLease:async()=>{if(!fixture.persistent)throw Error('PERSISTENCE');return true;},checkExecutor:async()=>fixture.leaseValid,
}));
vi.mock('@/client/downloads/transfer',async original=>{const module=await original<any>();return {...module,downloadPlan:vi.fn(async(ids:string[])=>({items:fixture.items.filter(item=>ids.includes(item.publicId))})),reauthorize:vi.fn(async(items: DownloadPlanItem[])=>({items,totalBytes:items.reduce((sum,item)=>sum+item.size,0)})),fetchOriginal:vi.fn(async(item:any)=>({size:item.size} as Blob))};});
vi.mock('@/client/downloads/worker-client',()=>({hashDownloadBlob:async()=> 'a'.repeat(64),DownloadWorker:class{async hash(){return 'a'.repeat(64);}async collection(){return new Blob(['archive']);}async startHash(){}async chunk(){}async endHash(){return 'a'.repeat(64);}close(){}}}));
vi.mock('@/client/lib/chart-activity',()=>({recordChartActivity:vi.fn(async()=>true)}));
import {DownloadStore,type DirectoryHandle} from '@/client/downloads/store';
import {activateDownloadScope} from '@/client/downloads/persistence';
import {fetchOriginal, reauthorize} from '@/client/downloads/transfer';
import {recordChartActivity} from '@/client/lib/chart-activity';
let store:DownloadStore;
const item=(publicId:string,size=3)=>({publicId,versionId:'12345678-1234-4234-8234-123456789abc',size,sha256:'a'.repeat(64),url:`/api/v1/charts/${publicId}/download?expectedVersion=12345678-1234-4234-8234-123456789abc`});
beforeEach(()=>{fixture.persistent=true;fixture.leaseValid=true;fixture.items=[];fixture.files.clear();fixture.jobs.clear();vi.clearAllMocks();Object.defineProperty(navigator,'locks',{value:{request:async(_name:any,_options:any,fn:any)=>fn({name:'test'})},configurable:true});Object.defineProperty(navigator,'onLine',{value:true,configurable:true});vi.stubGlobal('fetch',vi.fn(async()=>new Response(new Uint8Array([1,2,3]))));vi.spyOn(HTMLAnchorElement.prototype,'click').mockImplementation(()=>{});vi.spyOn(URL,'createObjectURL').mockReturnValue('blob:test');vi.spyOn(URL,'revokeObjectURL').mockImplementation(()=>{});store=new DownloadStore();});
afterEach(()=>{store.halt();vi.restoreAllMocks();vi.unstubAllGlobals();});
async function ready(items:any[]){fixture.items=items;await store.activate('a');await store.enqueue(items.map(i=>i.publicId));await waitFor(()=>expect(store.getSnapshot().busy).toBe(false));return store.getSnapshot().jobs[0];}
test('native original link remains usable when both locks and IndexedDB are unavailable',async()=>{fixture.persistent=false;Object.defineProperty(navigator,'locks',{value:undefined,configurable:true});const job=await ready([item('1')]);await store.saveItem(job.id,'1');expect(HTMLAnchorElement.prototype.click).toHaveBeenCalledOnce();expect(URL.createObjectURL).not.toHaveBeenCalled();expect(store.getSnapshot().jobs).toHaveLength(0);});
test('save URLs retain the completed-payload budget until revoked',async()=>{const job=await ready([item('1',128*1024*1024)]);await store.saveCollection(job.id);expect(store.getSnapshot().jobs).toHaveLength(0);expect(fixture.files.size).toBe(1);fixture.items=[item('2')];await store.enqueue(['2']);await waitFor(()=>expect(store.getSnapshot().busy).toBe(false));expect(store.getSnapshot().jobs[0].warning).toBe('budget');});
test('cancelling a directory save waits for close and never records old work as written',async()=>{const job=await ready([item('1')]);let release!:()=>void;const closed=new Promise<void>(resolve=>{release=resolve;}),writer={write:vi.fn(async()=>{}),close:vi.fn(()=>closed),abort:vi.fn(async()=>{})};const directory:DirectoryHandle={getDirectoryHandle:async()=>directory,getFileHandle:async()=>({createWritable:async()=>writer})};const saving=store.saveDirectory(job.id,directory).catch(()=>{});await waitFor(()=>expect(writer.close).toHaveBeenCalledOnce());let done=false;const cancelling=store.cancel(job.id).then(()=>{done=true;});await Promise.resolve();expect(done).toBe(false);expect(writer.abort).toHaveBeenCalled();release();await Promise.all([saving,cancelling]);expect(store.getSnapshot().jobs).toHaveLength(0);expect(store.getSnapshot().history).toHaveLength(0);});
test('a legitimate 50-file directory batch stays below the plan quota',async()=>{const job=await ready(Array.from({length:50},(_,i)=>item(String(i+1))));const directory:DirectoryHandle={getDirectoryHandle:async()=>directory,getFileHandle:async()=>({createWritable:async()=>({write:async()=>{},close:async()=>{},abort:async()=>{}})})};await store.saveDirectory(job.id,directory);expect(reauthorize).toHaveBeenCalledTimes(101);expect(store.getSnapshot().history).toHaveLength(1);});

test('an expired fallback lease fences a suspended writer before more bytes or close',async()=>{Object.defineProperty(navigator,'locks',{value:undefined,configurable:true});const job=await ready([item('1')]);let release!:()=>void;const written=new Promise<void>(resolve=>{release=resolve;}),writer={write:vi.fn(()=>written),close:vi.fn(async()=>{}),abort:vi.fn(async()=>{})};const directory:DirectoryHandle={getDirectoryHandle:async()=>directory,getFileHandle:async()=>({createWritable:async()=>writer})};const saving=store.saveDirectory(job.id,directory);await waitFor(()=>expect(writer.write).toHaveBeenCalledOnce());fixture.leaseValid=false;release();await expect(saving).rejects.toMatchObject({code:'busy'});expect(writer.close).not.toHaveBeenCalled();expect(writer.abort).toHaveBeenCalled();expect(store.getSnapshot().history).toHaveLength(0);});

test('scope invalidation releases object URLs and their cleanup timers immediately',async()=>{const job=await ready([item('1')]);vi.useFakeTimers();try{await store.saveCollection(job.id);expect(vi.getTimerCount()).toBe(1);store.halt();expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:test');expect(vi.getTimerCount()).toBe(0);}finally{vi.useRealTimers();}});

test("starting from an older detail page does not enqueue the newly published version", async () => {
  fixture.items = [item("1")];
  await store.activate("a");
  await expect(store.enqueue(["1"], "files", { expectedVersion: "different-version" })).rejects.toMatchObject({ code: "changed" });
  expect(store.getSnapshot().jobs).toHaveLength(0);
  expect(fetchOriginal).not.toHaveBeenCalled();
});

test("an inline save does not pause another download", async () => {
  const finished = await ready([item("1")]);
  let release!: (blob: Blob) => void;
  vi.mocked(fetchOriginal).mockImplementationOnce(() => new Promise<Blob>(resolve => { release = resolve; }));
  fixture.items.push(item("2"));
  await store.enqueue(["2"]);
  await waitFor(() => expect(fetchOriginal).toHaveBeenCalledTimes(2));
  expect(store.getSnapshot().jobs[1]?.state).toBe("running");
  await expect(store.saveItem(finished.id, "1", { preserveQueue: true })).rejects.toMatchObject({ code: "busy" });
  expect(store.getSnapshot().jobs[1]?.state).toBe("running");
  release(new Blob(["zip"]));
  await waitFor(() => expect(store.getSnapshot().busy).toBe(false));
  await store.saveItem(finished.id, "1", { preserveQueue: true });
  expect(store.getSnapshot().jobs).toHaveLength(1);
  expect(store.getSnapshot().jobs[0]?.items[0]?.status).toBe("ready");
});

test("managed controls are unavailable until the download scope is ready", async () => {
  let activate!: (identity: Awaited<ReturnType<typeof activateDownloadScope>>) => void;
  vi.mocked(activateDownloadScope).mockImplementationOnce(() => new Promise(resolve => { activate = resolve; }));
  const activating = store.activate("a");
  expect(store.getSnapshot().scope).toBeNull();
  activate({ ...fixture.identity, changed: false });
  await activating;
  expect(store.getSnapshot().scope).toBe("a");
});

test("a CAS job saves a browser-generated ZIP without IndexedDB or Web Locks", async () => {
  fixture.persistent = false;
  Object.defineProperty(navigator, "locks", { value: undefined, configurable: true });
  const sha256 = "039058c6f2c0cb492c533b0a4d14ef77cc0f78abccced5287d84a1a2011cfb81";
  const url = publicB2FileUrl(sha256, "txt");
  const job = await ready([{ ...item("1"), files: [{ path: "歌/maidata.txt", size: 3, sha256, url }] }]);
  expect(job.items[0].status).toBe("ready");
  expect(fetchOriginal).not.toHaveBeenCalled();
  expect(fetch).toHaveBeenCalledWith(url, expect.objectContaining({ credentials: "omit", redirect: "error" }));
  await store.saveItem(job.id, "1");
  const zip = vi.mocked(URL.createObjectURL).mock.calls[0][0] as Blob;
  expect(unzipSync(new Uint8Array(await zip.arrayBuffer()))).toEqual({ "歌/maidata.txt": new Uint8Array([1, 2, 3]) });
  expect(store.getSnapshot().history).toHaveLength(1);
});

test("a restored legacy queue item upgrades to CAS on its fixed version", async () => {
  const legacy = item("1");
  const sha256 = "039058c6f2c0cb492c533b0a4d14ef77cc0f78abccced5287d84a1a2011cfb81";
  const current = { ...legacy, files: [{ path: "maidata.txt", size: 3, sha256, url: publicB2FileUrl(sha256, "txt") }] };
  vi.mocked(reauthorize).mockResolvedValueOnce({ items: [current], totalBytes: 3 });
  const job = await ready([legacy]);
  expect(job.items[0].status).toBe("ready");
  expect(job.items[0].files).toEqual(current.files);
  expect(fetchOriginal).not.toHaveBeenCalled();
});

test("directory saving writes a verified CAS ZIP and aborts before committing corrupt objects", async () => {
  const sha256 = "039058c6f2c0cb492c533b0a4d14ef77cc0f78abccced5287d84a1a2011cfb81";
  const url = publicB2FileUrl(sha256, "txt");
  const job = await ready([
    { ...item("1"), files: [{ path: "maidata.txt", size: 3, sha256, url }] },
    { ...item("2"), files: [{ path: "歌/maidata.txt", size: 3, sha256, url }] },
  ]);
  const parts: Uint8Array<ArrayBuffer>[] = [];
  const written = {
    write: vi.fn(async (part: Uint8Array) => { parts.push(part.slice()); }),
    close: vi.fn(async () => {}),
    abort: vi.fn(async () => {}),
  };
  const rejected = {
    write: vi.fn(async (_part: Uint8Array) => {}),
    close: vi.fn(async () => {}),
    abort: vi.fn(async () => {}),
  };
  const directory: DirectoryHandle = {
    getDirectoryHandle: async () => directory,
    getFileHandle: async name => ({ createWritable: async () => name.startsWith("1-") ? written : rejected }),
  };
  vi.mocked(fetch)
    .mockResolvedValueOnce(new Response(new Uint8Array([1, 2, 3])))
    .mockResolvedValueOnce(new Response(new Uint8Array([3, 2, 1])));
  await expect(store.saveDirectory(job.id, directory)).rejects.toMatchObject({ code: "corrupt" });
  expect(written.close).toHaveBeenCalledOnce();
  const bytes = new Uint8Array(await new Blob(parts).arrayBuffer());
  expect(unzipSync(bytes)).toEqual({ "maidata.txt": new Uint8Array([1, 2, 3]) });
  expect(rejected.close).not.toHaveBeenCalled();
  expect(rejected.abort).toHaveBeenCalledOnce();
  expect(store.getSnapshot().history).toHaveLength(0);
  expect(recordChartActivity).toHaveBeenCalledTimes(1);
  expect(recordChartActivity).toHaveBeenCalledWith("downloads", ["1"]);
});
