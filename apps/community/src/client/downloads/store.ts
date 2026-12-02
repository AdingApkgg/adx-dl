import {DOWNLOAD_BATCH_LIMIT,DOWNLOAD_CACHE_BYTES,DOWNLOAD_PENDING_LIMIT,type DownloadItem,type DownloadPlanItem} from "@/shared/downloads";
import {downloadPlan,reauthorize,fetchOriginal,openOriginal,DownloadFailure,planOnly,transient,retryDelay,wait} from "./transfer";
import { chartExportName, type ChartArchiveFormat } from "./chart-export";
import {DownloadWorker,hashDownloadBlob} from "./worker-client";
import * as persistence from "./persistence";
import type {DownloadJob,DownloadHistory,Scope} from "./persistence";
export type DownloadSnapshot={scope:string|null;jobs:DownloadJob[];history:DownloadHistory[];persistent:boolean;busy:boolean;failure:string|null};
export type DirectoryHandle={getDirectoryHandle:(name:string,options:{create:boolean})=>Promise<DirectoryHandle>;getFileHandle:(name:string,options:{create:boolean})=>Promise<{createWritable:()=>Promise<{write:(chunk:Uint8Array)=>Promise<void>;close:()=>Promise<void>;abort:()=>Promise<void>}>}>};
const serverSnapshot:DownloadSnapshot={scope:null,jobs:[],history:[],persistent:false,busy:false,failure:null};
export class DownloadStore{
 private snapshot:DownloadSnapshot=serverSnapshot;private listeners=new Set<()=>void>();private generation=0;private desiredScope:string|null=null;private scope:Scope|null=null;private running=false;private active:AbortController|null=null;private activeDone:Promise<void>|null=null;private blobs=new Map<string,Blob>();private cacheSizes=new Map<string,number>();private urls=new Map<string,{keys:string[];job:DownloadJob;scope:Scope;timer:ReturnType<typeof setTimeout>|undefined}>();private leased=false;private owner=crypto.randomUUID();private channel:BroadcastChannel|null=null;private lockHeld=false;private activeJobId:string|null=null;private cancelled=new Set<string>();
 getSnapshot=()=>this.snapshot;getServerSnapshot=()=>serverSnapshot;subscribe=(listener:()=>void)=>{this.listeners.add(listener);return()=>this.listeners.delete(listener);};
 private emit(patch:Partial<DownloadSnapshot>={}){this.snapshot={...this.snapshot,...patch,jobs:[...(patch.jobs??this.snapshot.jobs)]};for(const l of this.listeners)l();}
 private check(generation:number){if(generation!==this.generation||!this.scope)throw new DownloadFailure('scope');}
 private patch(job:DownloadJob){this.emit({jobs:this.snapshot.jobs.map(j=>j.id===job.id?{...job,items:[...job.items]}:j)});}
 private async persist(job:DownloadJob,generation:number){this.check(generation);if(this.snapshot.persistent&&this.scope)try{await persistence.saveDownloadJob(this.scope,job);}catch(e){this.check(generation);if(e instanceof Error&&e.message==='SCOPE_CHANGED')throw new DownloadFailure('scope');job.warning='persistence';this.emit({persistent:false});}this.check(generation);}
 async activate(scope:string){if(this.scope?.scope===scope||this.desiredScope===scope)return;this.desiredScope=scope;const generation=++this.generation;this.active?.abort();this.scope=null;this.blobs.clear();this.cacheSizes.clear();for(const [url,held] of this.urls){clearTimeout(held.timer);URL.revokeObjectURL(url);}this.urls.clear();this.emit({...serverSnapshot});try{const identity=await persistence.activateDownloadScope(scope);if(generation!==this.generation)return;this.scope=identity;if(identity.changed)this.channel?.postMessage({kind:'identity-change'});const saved=await persistence.loadDownloadState(identity),index=await persistence.downloadCacheIndex(identity);this.check(generation);this.cacheSizes=new Map(index.map(r=>[r.key,r.size]));this.emit({scope,jobs:saved.jobs,history:saved.history,persistent:true});}catch{if(generation!==this.generation)return;this.scope={scope,epoch:crypto.randomUUID()};this.emit({scope,persistent:false,failure:'persistence'});}}
 connect(onIdentityChange:()=>void){if(typeof BroadcastChannel==='function'){this.channel=new BroadcastChannel('adxc-download-identity');this.channel.onmessage=event=>{if(event.data?.kind!=='identity-change')return;this.halt();onIdentityChange();};}const offline=()=>{this.pauseAll();};window.addEventListener('offline',offline);return()=>{window.removeEventListener('offline',offline);this.channel?.close();this.channel=null;this.halt();};}
 halt(){this.desiredScope=null;++this.generation;this.active?.abort();this.scope=null;this.blobs.clear();this.cacheSizes.clear();for(const [url,held] of this.urls){clearTimeout(held.timer);URL.revokeObjectURL(url);}this.urls.clear();this.emit({...serverSnapshot});}
 async clear(){const scope=this.snapshot.scope;if(!scope)return;this.halt();await persistence.activateDownloadScope(`cleared:${crypto.randomUUID()}`).catch(()=>{});this.channel?.postMessage({kind:'identity-change'});await this.activate(scope);}
 async enqueue(
  publicIds: string[],
  mode: "files" | "collection" = "files",
  { expectedPlan, expectedVersion }: { expectedPlan?: DownloadPlanItem[]; expectedVersion?: string } = {},
 ) {
  const generation = this.generation;
  this.check(generation);
  if (!publicIds.length || publicIds.length > DOWNLOAD_BATCH_LIMIT) throw new DownloadFailure("budget");
  if (this.snapshot.jobs.length >= DOWNLOAD_PENDING_LIMIT) throw new DownloadFailure("budget");

  const planned = expectedPlan ? await reauthorize(expectedPlan) : await downloadPlan([...new Set(publicIds)]);
  this.check(generation);
  if (expectedVersion && (planned.items.length !== 1 || planned.items[0]?.versionId !== expectedVersion)) {
   throw new DownloadFailure("changed");
  }

  const duplicates = new Set(this.snapshot.jobs
   .filter(job => !["cancelled", "failed"].includes(job.state))
   .flatMap(job => job.items.filter(item => !["save_requested", "written", "cancelled"].includes(item.status)))
   .map(item => `${item.publicId}/${item.versionId}/${item.sha256}`));
  if (planned.items.some(item => duplicates.has(`${item.publicId}/${item.versionId}/${item.sha256}`))) {
   this.emit({ failure: "duplicate" });
   return false;
  }
  const large = planned.items.reduce((total, item) => total + item.size, 0) > DOWNLOAD_CACHE_BYTES;
  const job: DownloadJob = {
   id: crypto.randomUUID(),
   scope: this.scope!.scope,
   createdAt: Date.now(),
   mode,
   items: planned.items.map(item => ({ ...item, status: "queued", received: 0 })),
   state: large ? "paused" : "queued",
   ...(large ? { warning: "budget" } : {}),
  };
  this.emit({ jobs: [...this.snapshot.jobs, job], failure: null });
  await this.persist(job, generation);
  if (!large) void this.pump();
  return true;
 }
 private async execute<T>(fn:()=>Promise<T>,nativeFallback=false):Promise<T>{if(this.lockHeld)throw new DownloadFailure('busy');if(navigator.locks?.request)return navigator.locks.request('adxc-download-executor',{mode:'exclusive',ifAvailable:true},async lock=>{if(!lock)throw new DownloadFailure('busy');this.lockHeld=true;try{return await fn();}finally{this.lockHeld=false;}});if(nativeFallback&&!this.snapshot.persistent){this.lockHeld=true;try{return await fn();}finally{this.lockHeld=false;}}if(!await persistence.executorLease(this.owner))throw new DownloadFailure('busy');this.lockHeld=true;this.leased=true;const timer=setInterval(()=>{void persistence.executorLease(this.owner).then(ok=>{if(!ok)this.active?.abort();}).catch(()=>this.active?.abort());},5000);try{return await fn();}finally{clearInterval(timer);this.leased=false;this.lockHeld=false;await persistence.executorLease(this.owner,true).catch(()=>{});}}
 private async fence(generation:number,job:DownloadJob){this.assertJob(generation,job);this.active?.signal.throwIfAborted();if(this.leased&&!await persistence.checkExecutor(this.owner)){this.active?.abort();throw new DownloadFailure('busy');}this.assertJob(generation,job);this.active?.signal.throwIfAborted();}
 private async saveOperation(job:DownloadJob,fn:(signal:AbortSignal)=>Promise<void>,nativeFallback=false){const controller=new AbortController();this.active=controller;this.activeJobId=job.id;this.emit({busy:true});const operation=this.execute(()=>fn(controller.signal),nativeFallback).finally(()=>{if(this.active===controller){this.active=null;this.activeDone=null;this.activeJobId=null;this.emit({busy:false});if(this.scope)void this.pump();}});this.activeDone=operation;await operation;}
 private async pump(){if(this.running||this.active||!this.scope||!navigator.onLine)return;const job=this.snapshot.jobs.find(j=>j.state==='queued');if(!job)return;const generation=this.generation;this.running=true;this.activeJobId=job.id;this.emit({busy:true});this.active=new AbortController();const signal=this.active.signal;const operation=this.execute(()=>this.fetchJob(job,generation,signal));this.activeDone=operation.catch(e=>{if(generation!==this.generation)return;if(!signal.aborted){job.state='failed';job.warning=e instanceof DownloadFailure?e.code:'failed';this.patch(job);}}).finally(()=>{this.running=false;this.activeDone=null;this.active=null;this.activeJobId=null;this.emit({busy:false});if(this.scope)void this.pump();});await this.activeDone;}
 private async fetchJob(job:DownloadJob,generation:number,signal:AbortSignal){this.check(generation);if(this.snapshot.persistent&&this.scope){for(const entry of await persistence.downloadCacheIndex(this.scope))this.cacheSizes.set(entry.key,entry.size);}await this.fence(generation,job);const required=new Map(this.cacheSizes);for(const item of job.items)required.set(persistence.fileKey(job.scope,item),item.size);if([...required.values()].reduce((n,size)=>n+size,0)>DOWNLOAD_CACHE_BYTES)throw new DownloadFailure('budget');if(this.snapshot.persistent&&navigator.storage?.estimate){const estimate=await navigator.storage.estimate(),extra=[...required].filter(([key])=>!this.cacheSizes.has(key)).reduce((n,[,size])=>n+size,0);if(estimate.quota!==undefined&&estimate.usage!==undefined&&extra>estimate.quota-estimate.usage)throw new DownloadFailure('budget');}job.state='running';job.warning=undefined;this.patch(job);let cursor=0;
 const run=async()=>{while(cursor<job.items.length){const item=job.items[cursor++];if(['save_requested','written','cancelled'].includes(item.status))continue;this.check(generation);signal.throwIfAborted();item.status='fetching';item.failure=undefined;item.received=0;this.patch(job);try{const current=(await reauthorize([item],signal)).items[0];this.check(generation);const key=persistence.fileKey(job.scope,item);let blob=this.blobs.get(key)??null;if(!blob&&this.snapshot.persistent&&this.scope)blob=await persistence.getDownloadFile(this.scope,item);this.check(generation);if(!blob){let lastUI=0;blob=await fetchOriginal(current,{signal,onBytes:bytes=>{if(generation===this.generation){item.received=bytes;if(Date.now()-lastUI>=100||bytes===item.size){lastUI=Date.now();this.patch(job);}}}});}const digest=await hashDownloadBlob(blob,signal);this.check(generation);if(digest!==item.sha256||blob.size!==item.size)throw new DownloadFailure('corrupt');await this.fence(generation,job);this.blobs.set(key,blob);this.cacheSizes.set(key,blob.size);if(this.snapshot.persistent&&this.scope){try{await persistence.putDownloadFile(this.scope,item,blob);}catch(e){this.check(generation);if(e instanceof Error&&e.message==='SCOPE_CHANGED')throw new DownloadFailure('scope');if(e instanceof Error&&e.message==='BUDGET')throw new DownloadFailure('budget');job.warning='persistence';this.emit({persistent:false});}}this.check(generation);item.status='ready';item.received=item.size;await this.persist(job,generation);this.patch(job);}catch(e){if(signal.aborted||generation!==this.generation)throw e;item.status=e instanceof DownloadFailure&&e.code==='changed'?'changed':e instanceof DownloadFailure&&e.code==='unavailable'?'unavailable':'failed';item.failure=e instanceof DownloadFailure?e.code:'failed';this.patch(job);}}};
 const results=await Promise.allSettled([run(),run()]);const rejected=results.find(r=>r.status==='rejected');if(rejected?.status==='rejected')throw rejected.reason;this.check(generation);job.state=job.items.every(i=>['ready','save_requested','written','cancelled'].includes(i.status))?'ready':'failed';await this.persist(job,generation);this.patch(job);}
 pauseAll(){for(const job of this.snapshot.jobs)if(['queued','running'].includes(job.state))this.pause(job.id);}
 pause(id:string){const job=this.snapshot.jobs.find(j=>j.id===id);if(!job)return;if(this.activeJobId===id)this.active?.abort();job.state='paused';for(const item of job.items)if(['queued','fetching'].includes(item.status)){item.status='paused';item.received=0;}this.patch(job);void this.persist(job,this.generation).catch(()=>{});}
 resume(id:string){const job=this.snapshot.jobs.find(j=>j.id===id);if(!job||!this.scope||job.scope!==this.scope.scope)return;job.state='queued';for(const i of job.items)if(!['save_requested','written','cancelled'].includes(i.status))i.status='queued';this.patch(job);void this.pump();}
 async cancel(id:string){const job=this.snapshot.jobs.find(j=>j.id===id);if(!job)return;this.cancelled.add(id);this.pause(id);await this.activeDone?.catch(()=>{});const generation=this.generation;this.check(generation);job.state='cancelled';job.items.forEach(i=>{i.status='cancelled';});if(this.snapshot.persistent&&this.scope)await persistence.forgetDownloadJob(this.scope,job);for(const item of job.items){const key=persistence.fileKey(job.scope,item);if(!this.snapshot.jobs.some(j=>j.id!==id&&j.items.some(i=>persistence.fileKey(j.scope,i)===key))){this.blobs.delete(key);this.cacheSizes.delete(key);}}this.emit({jobs:this.snapshot.jobs.filter(j=>j.id!==id)});}
 private async stopForSave(){this.pauseAll();await this.activeDone?.catch(()=>{});}
 private async blob(item:DownloadItem,generation:number){this.check(generation);const key=persistence.fileKey(this.scope!.scope,item);let blob=this.blobs.get(key)??null;if(!blob&&this.snapshot.persistent)blob=await persistence.getDownloadFile(this.scope!,item);this.check(generation);if(!blob||blob.size!==item.size)throw new DownloadFailure('failed');return blob;}
 private held(key:string){return [...this.urls.values()].some(value=>value.keys.includes(key));}
 private referenced(key:string,except:string){return this.snapshot.jobs.some(job=>job.id!==except&&job.items.some(item=>persistence.fileKey(job.scope,item)===key));}
 private async recordHistory(job:DownloadJob,generation:number){this.check(generation);if(!job.items.every(i=>['save_requested','written'].includes(i.status)))return;this.emit({history:[{id:crypto.randomUUID(),scope:job.scope,finishedAt:Date.now(),publicIds:job.items.map(i=>i.publicId)},...this.snapshot.history].slice(0,8)});const retain=job.items.some(item=>this.held(persistence.fileKey(job.scope,item)));if(this.snapshot.persistent&&this.scope){await persistence.addDownloadHistory(this.scope,job).catch(()=>{});await persistence.forgetDownloadJob(this.scope,job,retain).catch(()=>{});}this.check(generation);for(const item of job.items){const key=persistence.fileKey(job.scope,item);if(!this.referenced(key,job.id)){this.blobs.delete(key);if(!this.held(key))this.cacheSizes.delete(key);}}this.emit({jobs:this.snapshot.jobs.filter(j=>j.id!==job.id)});}
 private holdSave(blob:Blob,job:DownloadJob,items:DownloadItem[],name:string){const url=URL.createObjectURL(blob),scope=this.scope!;const held={keys:items.map(item=>persistence.fileKey(job.scope,item)),job,scope,timer:undefined as ReturnType<typeof setTimeout>|undefined};this.urls.set(url,held);this.requestSave(url,name);held.timer=setTimeout(()=>{const saved=this.urls.get(url);URL.revokeObjectURL(url);this.urls.delete(url);if(!saved)return;for(const key of saved.keys)if(!this.held(key)&&!this.referenced(key,'')){this.blobs.delete(key);this.cacheSizes.delete(key);}if(this.scope?.epoch===scope.epoch&&!job.items.some(item=>this.held(persistence.fileKey(job.scope,item))))void persistence.releaseDownloadFiles(scope,job).catch(()=>{});},60000);}
 private assertJob(generation:number,job:DownloadJob){this.check(generation);if(this.cancelled.has(job.id))throw new DOMException('Aborted','AbortError');}
 private requestSave(url:string,name:string){const link=document.createElement('a');link.href=url;link.download=name;link.rel='noopener';document.body.append(link);link.click();link.remove();}
 async saveItem(
  jobId: string,
  publicId: string,
  { preserveQueue = false, format = "zip", title }: { preserveQueue?: boolean; format?: ChartArchiveFormat; title?: string } = {},
 ) {
  if (preserveQueue) {
   if (this.active) throw new DownloadFailure("busy");
  } else {
   await this.stopForSave();
  }
  const generation = this.generation;
  const job = this.snapshot.jobs.find(job => job.id === jobId);
  const item = job?.items.find(item => item.publicId === publicId);
  if (!job || !item) throw new DownloadFailure("failed");
  const nativeFallback = !navigator.locks?.request && !this.snapshot.persistent;
  if (format === "adx" && (item.status !== "ready" || nativeFallback)) throw new DownloadFailure("failed");

  const fallback = `${item.publicId}-${item.versionId}`;
  const name = `${title ? chartExportName(title, fallback) : fallback}.${format}`;
  await this.saveOperation(job, async signal => {
   try {
    if (item.status === "ready" && !nativeFallback) {
     const blob = await this.blob(item, generation);
     const worker = new DownloadWorker(signal);
     let archive: Blob;
     try {
      if (await worker.hash(blob) !== item.sha256) throw new DownloadFailure("corrupt");
      archive = format === "adx" ? await worker.chartAdx(blob, title ?? item.publicId) : blob;
     } finally {
      worker.close();
     }
     await reauthorize([item], signal);
     await this.fence(generation, job);
     this.holdSave(archive, job, [item], name);
    } else if (item.size > DOWNLOAD_CACHE_BYTES || job.warning === "budget" || nativeFallback) {
     await reauthorize([item], signal);
     await this.fence(generation, job);
     this.requestSave(item.url, name);
    } else throw new DownloadFailure("failed");
    item.status = "save_requested";
    this.patch(job);
    await this.persist(job, generation);
    await this.recordHistory(job, generation);
   } catch (error) {
    if (generation === this.generation && error instanceof DownloadFailure) {
     item.status = error.code === "changed" ? "changed" : error.code === "unavailable" ? "unavailable" : "failed";
     item.failure = error.code;
     this.patch(job);
    }
    throw error;
   }
  }, nativeFallback);
 }
 async saveCollection(jobId:string){await this.stopForSave();const generation=this.generation,job=this.snapshot.jobs.find(j=>j.id===jobId);if(!job||job.items.some(i=>i.status!=='ready')||job.items.reduce((n,i)=>n+i.size,0)>DOWNLOAD_CACHE_BYTES)throw new DownloadFailure('budget');await this.saveOperation(job,async signal=>{const worker=new DownloadWorker(signal);try{await reauthorize(job.items,signal);await this.fence(generation,job);const files=[];for(const item of job.items){const blob=await this.blob(item,generation);if(await worker.hash(blob)!==item.sha256)throw new DownloadFailure('corrupt');files.push({item:planOnly(item),blob});}const archive=await worker.collection(files);await reauthorize(job.items,signal);await this.fence(generation,job);this.holdSave(archive,job,job.items,`adxc-collection-${job.id}.zip`);for(const i of job.items)i.status='save_requested';this.patch(job);await this.persist(job,generation);await this.recordHistory(job,generation);}finally{worker.close();}});}
 async saveDirectory(jobId:string,directory:DirectoryHandle){await this.stopForSave();const generation=this.generation,job=this.snapshot.jobs.find(j=>j.id===jobId);if(!job)throw new DownloadFailure('failed');await this.saveOperation(job,async signal=>{const plan=await reauthorize(job.items,signal);await this.fence(generation,job);const folder=await directory.getDirectoryHandle(`adxc-${crypto.randomUUID()}`,{create:true});for(const [index,item] of job.items.entries()){const current=plan.items[index];for(let attempt=0;attempt<=3;attempt++){await this.fence(generation,job);let response:Response;try{response=await openOriginal(current,signal);}catch(e){signal.throwIfAborted();if(attempt===3)throw e;await wait(750*2**attempt,signal);continue;}if(response.status===409)throw new DownloadFailure('changed');if(!response.ok||!response.body){await response.body?.cancel();if(transient.has(response.status)&&attempt<3){await wait(retryDelay(response,attempt),signal);continue;}throw new DownloadFailure([403,404,410].includes(response.status)?'unavailable':'failed');}await this.fence(generation,job);const handle=await folder.getFileHandle(`${item.publicId}-${item.versionId}.zip`,{create:true}),writer=await handle.createWritable(),hash=new DownloadWorker(signal),abort=()=>{void writer.abort().catch(()=>{});};signal.addEventListener('abort',abort,{once:true});try{await this.fence(generation,job);await hash.startHash();const reader=response.body.getReader();let received=0;try{while(true){const next=await reader.read();await this.fence(generation,job);if(next.done)break;received+=next.value.length;if(received>item.size)throw new DownloadFailure('corrupt');await hash.chunk(next.value);await this.fence(generation,job);await writer.write(next.value);await this.fence(generation,job);item.received=received;item.status='fetching';this.patch(job);}}finally{await reader.cancel().catch(()=>{});}if(received!==item.size||await hash.endHash()!==item.sha256)throw new DownloadFailure('corrupt');await reauthorize([item],signal);await this.fence(generation,job);await writer.close();await this.fence(generation,job);item.status='written';this.patch(job);await this.persist(job,generation);break;}catch(e){await writer.abort().catch(()=>{});if(!signal.aborted&&e instanceof TypeError&&attempt<3){await wait(750*2**attempt,signal);continue;}item.status=e instanceof DownloadFailure&&e.code==='changed'?'changed':'failed';this.patch(job);throw e;}finally{signal.removeEventListener('abort',abort);hash.close();}}}await this.recordHistory(job,generation);});}
}
