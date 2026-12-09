import {Hono} from 'hono';
import type {AppEnv} from '../app-env';
import {socialStorage} from './community-social';
import {parseDiscoveryInput,type DiscoveryCharts,type DiscoveryExtras} from '@/shared/discovery-search';
import {isInProcessRequest} from '../in-process-api';
import {StorageError} from '../storage/errors';
import {searchPublic,suggestPublic} from '../discovery/search';
import {discoverPublic,authorDirectory,tagDirectory} from '../discovery/catalog';
import {HTTPException} from 'hono/http-exception';
function input(c:{req:{url:string}}){try{return parseDiscoveryInput(new URL(c.req.url).searchParams);}catch{throw new HTTPException(400);}}
export const discoveryRoutes=new Hono<AppEnv>().use(async(c,next)=>{c.header('cache-control','private, no-store');c.header('x-content-type-options','nosniff');await next();})
 .get('/search/suggestions',async c=>{const i=input(c);return c.json(await suggestPublic(socialStorage(c),i.filters.q));})
 .get('/search',async c=>c.json(await searchPublic(socialStorage(c),input(c))))
 .get('/discovery',async c=>c.json(await discoverPublic(socialStorage(c))))
 .get('/discovery/stream',c=>{
  if(!isInProcessRequest(c)) throw new HTTPException(404);
  const storage=socialStorage(c);
  const canceled=new AbortController();
  const signal=AbortSignal.any([c.req.raw.signal,canceled.signal]);
  const encoder=new TextEncoder();
  // Two bounded NDJSON frames on the in-process transport, so auth and the
  // read-only snapshot each run once. Missing frames mean unavailable sections.
  const body=new ReadableStream<Uint8Array>({
   async start(controller){
    const send=(frame:DiscoveryCharts|DiscoveryExtras)=>{
     if(!signal.aborted) controller.enqueue(encoder.encode(`${JSON.stringify(frame)}\n`));
    };
    try {
     const {lists,tags,daily}=await discoverPublic(storage,{charts:send,signal});
     send({lists,tags,daily} satisfies DiscoveryExtras);
    } catch(error) {
     if(!signal.aborted&&!(error instanceof StorageError||error instanceof HTTPException)){
      controller.error(error);
      return;
     }
    }
    if(!canceled.signal.aborted) controller.close();
   },
   cancel(){canceled.abort();},
  });
  return c.body(body,200,{'Content-Type':'application/x-ndjson'});
 })
 .get('/authors',async c=>c.json(await authorDirectory(socialStorage(c),{q:c.req.query('q'),cursor:c.req.query('cursor'),sort:c.req.query('sort')})))
 .get('/tags',async c=>c.json(await tagDirectory(socialStorage(c),{q:c.req.query('q'),cursor:c.req.query('cursor')})));
