import {discoverySearchParams,parseDiscoveryInput} from '@/shared/discovery-search';
import {publicChartFiltersFromParams,publicChartSearchParams} from '@/shared/public-chart-search';
import {ApiError,expectOk,okJson,type ApiClient} from '@/shared/api-client';
import type {SearchResult,SearchHit,DiscoveryPage,DiscoveryCharts,DiscoveryExtras,AuthorSummary,DirectoryPage,SearchFacets} from '@/shared/discovery-search';
import type {PublicChartDto} from '@/shared/charts';
import type {PublicListSummary} from '@/shared/library';
// The in-process response has at most two frames, in charts/extras order.
export async function openDiscoveryStream(api:ApiClient,signal:AbortSignal){
 let reader:ReadableStreamDefaultReader<Uint8Array>;
 try{
  const {body}=await expectOk(await api.api.v1.discovery.stream.$get({},{init:{cache:'no-store',signal}}));
  if(!body) throw new Error('Missing discovery stream');
  reader=body.getReader();
 }catch(error){
  if(error instanceof ApiError&&(error.status===401||error.status===403)) throw error;
  return {charts:Promise.resolve(null),extras:Promise.resolve(null)};
 }
 const decoder=new TextDecoder();
 let pending='';
 const stop=()=>{void reader.cancel().catch(()=>undefined);};
 signal.addEventListener('abort',stop,{once:true});
 if(signal.aborted) stop();
 async function frame<T>():Promise<T>{
  for(;;){
   signal.throwIfAborted();
   const end=pending.indexOf('\n');
   if(end!==-1){
    const value=JSON.parse(pending.slice(0,end)) as T;
    pending=pending.slice(end+1);
    return value;
   }
   const {done,value}=await reader.read();
   if(done) throw new Error('Incomplete discovery stream');
   pending+=decoder.decode(value,{stream:true});
  }
 }
 const charts=frame<DiscoveryCharts>().catch(()=>null);
 const extras=charts.then(value=>value?frame<DiscoveryExtras>():null).catch(()=>null).finally(()=>{
  signal.removeEventListener('abort',stop);
  stop();
 });
 return {charts,extras};
}

export function discoveryApi(api:ApiClient){const r=api.api.v1;return {
 search:async(params:URLSearchParams):Promise<SearchResult>=>okJson(await r.search.$get({query:Object.fromEntries(discoverySearchParams(parseDiscoveryInput(params)))},{init:{cache:'no-store'}})),
 suggestions:async(q:string,signal?:AbortSignal):Promise<SearchHit[]>=>okJson(await r.search.suggestions.$get({query:{q}},{init:{cache:'no-store',signal}})),
 discover:async(signal?:AbortSignal):Promise<DiscoveryPage>=>okJson(await r.discovery.$get({},{init:{cache:'no-store',signal}})),
 authors:async(params:URLSearchParams):Promise<DirectoryPage<AuthorSummary>>=>okJson(await r.authors.$get({query:Object.fromEntries(params)},{init:{cache:'no-store'}})),
 tags:async(params:URLSearchParams):Promise<DirectoryPage<SearchFacets['tags'][number]>>=>okJson(await r.tags.$get({query:Object.fromEntries(params)},{init:{cache:'no-store'}})),
 random:async(params:URLSearchParams=new URLSearchParams()):Promise<PublicChartDto|null>=>okJson(await r.charts.random.$get({query:Object.fromEntries(publicChartSearchParams(publicChartFiltersFromParams(params)))},{init:{cache:'no-store'}})),
 lists:async(id:string,signal?:AbortSignal):Promise<PublicListSummary[]>=>okJson(await r.charts[':id']['public-lists'].$get({param:{id}},{init:{cache:'no-store',signal}})),
};}
