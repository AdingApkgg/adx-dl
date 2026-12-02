import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex } from "@noble/hashes/utils.js";
import {downloadPlanItem,DOWNLOAD_CACHE_BYTES,type DownloadPlanItem,type DownloadPlanFile,downloadPlanInput,downloadManifestIdentity,downloadTransferSize} from "@/shared/downloads";
import { createStoreZip } from "./collection";
export class DownloadFailure extends Error{constructor(readonly code:'changed'|'unavailable'|'failed'|'corrupt'|'budget'|'busy'|'scope'){super(code);}}
export type TransferOptions={signal:AbortSignal;fetcher?:typeof fetch;onBytes?:(bytes:number)=>void;delay?:(ms:number,signal:AbortSignal)=>Promise<void>};
export const planOnly=(item:DownloadPlanItem):DownloadPlanItem=>({publicId:item.publicId,versionId:item.versionId,size:item.size,sha256:item.sha256,url:item.url,...(item.cdnUrl ? {cdnUrl:item.cdnUrl} : {}),...(item.files ? {files:item.files} : {})});
export async function wait(ms:number,signal:AbortSignal){signal.throwIfAborted();await new Promise<void>((resolve,reject)=>{const abort=()=>{clearTimeout(timer);reject(new DOMException('Aborted','AbortError'));};const timer=setTimeout(()=>{signal.removeEventListener('abort',abort);resolve();},ms);signal.addEventListener('abort',abort,{once:true});});}
export async function downloadPlan(publicIds:string[],signal:AbortSignal=new AbortController().signal,fetcher:typeof fetch=fetch,delay:TransferOptions['delay']=wait){const input=downloadPlanInput.parse({publicIds});for(let attempt=0;attempt<=3;attempt++){signal.throwIfAborted();let response:Response;try{response=await fetcher('/api/v1/download-plans',{method:'POST',credentials:'same-origin',cache:'no-store',redirect:'error',headers:{'content-type':'application/json'},body:JSON.stringify(input),signal});}catch(e){if(signal.aborted)throw e;if(attempt===3)throw new DownloadFailure('failed');await delay(750*2**attempt,signal);continue;}if(!response.ok){if(transient.has(response.status)&&attempt<3){await response.body?.cancel();await delay(retryDelay(response,attempt),signal);continue;}throw new DownloadFailure([403,404,410].includes(response.status)?'unavailable':'failed');}const value=await response.json();if(!value||!Array.isArray(value.items)||value.items.length!==publicIds.length)throw new DownloadFailure('failed');const items:DownloadPlanItem[]=value.items.map((i:unknown)=>downloadPlanItem.parse(i));if(items.some((i,index)=>i.publicId!==publicIds[index]))throw new DownloadFailure('failed');return {items,totalBytes:items.reduce((n,i)=>n+downloadTransferSize(i),0)};}throw new DownloadFailure('failed');}
export async function reauthorize(items:DownloadPlanItem[],signal?:AbortSignal,fetcher:typeof fetch=fetch){const current=await downloadPlan(items.map(i=>i.publicId),signal,fetcher);if(current.items.some((i,index)=>{
 const old=items[index];
 return i.versionId!==old.versionId||i.sha256!==old.sha256||i.size!==old.size||
  (old.files!==undefined&&(!i.files||downloadManifestIdentity(i.files)!==downloadManifestIdentity(old.files)));
}))throw new DownloadFailure('changed');return current;}
export const transient=new Set([408,425,429,500,502,503,504,521,522,523,524]);
export function retryDelay(response:Response,attempt:number){const raw=response.headers.get('retry-after');if(raw){const seconds=Number(raw),date=Date.parse(raw);const ms=Number.isFinite(seconds)?seconds*1000:Number.isFinite(date)?date-Date.now():0;if(ms>0)return Math.min(2147483647,ms);}return Math.min(8000,750*2**attempt);}
export async function openOriginal(item: DownloadPlanItem, signal: AbortSignal, fetcher = fetch) {
  if (item.files) throw new DownloadFailure("failed");
  if (item.cdnUrl) {
    try {
      const response = await fetcher(item.cdnUrl, { credentials: "omit", redirect: "error", signal });
      if (response.status === 200 && response.body) return response;
      await response.body?.cancel();
    } catch {
      signal.throwIfAborted();
    }
  }
  return fetcher(item.url, { credentials: "same-origin", cache: "no-store", redirect: "error", signal });
}
/** A failed prefix is never a checkpoint. Each retry fetches the complete expected original. */
export async function fetchOriginal(item:DownloadPlanItem,options:TransferOptions):Promise<Blob>{downloadPlanItem.parse(planOnly(item));if(item.size>DOWNLOAD_CACHE_BYTES)throw new DownloadFailure('budget');const fetcher=options.fetcher??fetch,delay=options.delay??wait;
 for(let attempt=0;attempt<=3;attempt++){options.signal.throwIfAborted();let response:Response|undefined;try{response=await openOriginal(item, options.signal, fetcher);if(response.status===409)throw new DownloadFailure('changed');if([403,404,410].includes(response.status))throw new DownloadFailure('unavailable');if(!response.ok){if(!transient.has(response.status)||attempt===3)throw new DownloadFailure('failed');await response.body?.cancel();await delay(retryDelay(response,attempt),options.signal);continue;}if(!response.body)throw new DownloadFailure('corrupt');const length=response.headers.get('content-length');if(length!==null&&Number(length)!==item.size)throw new DownloadFailure('corrupt');const reader=response.body.getReader(),parts:BlobPart[]=[];let count=0;try{while(true){options.signal.throwIfAborted();const chunk=await reader.read();if(chunk.done)break;count+=chunk.value.byteLength;if(count>item.size||count>DOWNLOAD_CACHE_BYTES)throw new DownloadFailure('corrupt');parts.push(chunk.value.slice().buffer);options.onBytes?.(count);}if(count!==item.size)throw new DownloadFailure('corrupt');return new Blob(parts,{type:'application/zip'});}finally{await reader.cancel().catch(()=>{});reader.releaseLock();}}
 catch(e){if(options.signal.aborted)throw new DOMException('Aborted','AbortError');if(e instanceof DownloadFailure)throw e;if(attempt===3)throw new DownloadFailure('failed');await delay(750*2**attempt,options.signal);}}
 throw new DownloadFailure('failed');
}

async function fetchScatterFile(
  file: DownloadPlanFile,
  options: TransferOptions,
  onBytes: (bytes: number) => void,
): Promise<Blob> {
  const { signal, fetcher = fetch, delay = wait } = options;
  signal.throwIfAborted();
  if (!file.url) return new Blob();
  for (let attempt = 0; attempt <= 3; attempt++) {
    signal.throwIfAborted();
    let response: Response | undefined;
    try {
      response = await fetcher(file.url, { credentials: "omit", redirect: "error", signal });
      if (response.status !== 200) {
        await response.body?.cancel();
        if ([403, 404, 410].includes(response.status)) throw new DownloadFailure("unavailable");
        if (attempt === 3 || !transient.has(response.status)) throw new DownloadFailure("failed");
        await delay(retryDelay(response, attempt), signal);
        continue;
      }
      // Fetch decodes the HTTP body. The content-length header may describe a compressed transfer.
      if (!response.body) throw new DownloadFailure("corrupt");

      const reader = response.body.getReader();
      const hash = sha256.create();
      const parts: BlobPart[] = [];
      let received = 0;
      try {
        while (true) {
          signal.throwIfAborted();
          const next = await reader.read();
          if (next.done) break;
          received += next.value.byteLength;
          if (received > file.size) throw new DownloadFailure("corrupt");
          hash.update(next.value);
          parts.push(next.value.slice().buffer);
          onBytes(received);
        }
      } finally {
        await reader.cancel().catch(() => {});
        reader.releaseLock();
      }
      signal.throwIfAborted();
      if (received !== file.size || bytesToHex(hash.digest()) !== file.sha256) throw new DownloadFailure("corrupt");
      return new Blob(parts);
    } catch (error) {
      signal.throwIfAborted();
      if (error instanceof DownloadFailure) {
        await response?.body?.cancel().catch(() => {});
        throw error;
      }
      if (attempt === 3) throw new DownloadFailure("failed");
      onBytes(0);
      await delay(750 * 2 ** attempt, signal);
    }
  }
  throw new DownloadFailure("failed");
}

/** Downloads and verifies each content-addressed object before adding it to the archive. */
export async function* scatterZipSources(item: DownloadPlanItem, options: TransferOptions) {
  const { files } = downloadPlanItem.parse(planOnly(item));
  if (!files) throw new DownloadFailure("failed");

  // Hold a verified Blob only while another path in this archive still needs it.
  const remaining = new Map<string, number>();
  const verified = new Map<string, Blob>();
  for (const { url, sha256 } of files) if (url) remaining.set(sha256, (remaining.get(sha256) ?? 0) + 1);
  let received = 0;
  for (const file of files) {
    options.signal.throwIfAborted();
    const cached = file.url ? verified.get(file.sha256) : undefined;
    const blob = cached ?? await fetchScatterFile(file, options, size => options.onBytes?.(received + size));
    if (blob.size !== file.size) throw new DownloadFailure("corrupt");
    received += blob.size;
    options.onBytes?.(received);
    if (file.url) {
      const uses = (remaining.get(file.sha256) ?? 1) - 1;
      if (uses) {
        remaining.set(file.sha256, uses);
        verified.set(file.sha256, blob);
      } else {
        remaining.delete(file.sha256);
        verified.delete(file.sha256);
      }
    }
    yield { name: file.path, blob };
  }
}

export function fetchScatterZip(item: DownloadPlanItem, options: TransferOptions) {
  return createStoreZip(scatterZipSources(item, options), options.signal);
}
