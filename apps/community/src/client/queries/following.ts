import type { ApiClient } from "@/shared/api-client";
import { okJson } from "@/shared/api-client";
import type { FollowerFilter, FollowersPage, FollowInput, FollowingItem, FollowingPage, FollowingUpdate, FollowState } from "@/shared/following";
type Rpc=(args?:{query?:Record<string,string>;json?:unknown},options?:{headers?:Record<string,string>;init:RequestInit})=>Promise<Response>;
type Node={ [key:string]:unknown };
type FollowerQuery = { cursor?: string; q?: string; filter?: FollowerFilter };
export function followingApi(api:ApiClient) {
 async function call<T>(method:string,path:string,body?:unknown,query:Record<string,string>={},actorId?:string):Promise<T> {
  let node=api as unknown as Node;
  for(const part of ["api","v1","me","following",...path.split("/").filter(Boolean)])node=node[part] as Node;
  return await okJson(await (node[`$${method}`] as Rpc)({query,...(body!==undefined?{json:body}:{})},{
    init:{cache:"no-store"},
    headers:{...(method!=="get"?{"content-type":"application/json"}:{}),...(actorId?{"X-AstroDX-Actor":actorId}:{})},
  })) as T;
 }
 return {state:(id:string)=>call<FollowState>("get",`authors/${encodeURIComponent(id)}`),
  set:(id:string,input:FollowInput,actorId?:string)=>call<FollowState>("put",`authors/${encodeURIComponent(id)}`,input,undefined,actorId),
  list:(cursor?:string)=>call<FollowingPage<FollowingItem>>("get","",undefined,cursor?{cursor}:{}),
  feed:(cursor?:string)=>call<FollowingPage<FollowingUpdate>>("get","feed",undefined,cursor?{cursor}:{}),
  followers:({cursor,q,filter}:FollowerQuery={})=>call<FollowersPage>("get","followers",undefined,{
    ...(cursor?{cursor}:{}),...(q?{q}:{}),...(filter?{filter}:{}),
  })};
}
