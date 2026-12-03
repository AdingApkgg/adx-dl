import type { ApiClient } from "@/shared/api-client";
import { expectOk, okJson } from "@/shared/api-client";
import type { BlockedAccountItem, FollowerFilter, FollowersPage, FollowInput, FollowingItem, FollowingPage, FollowingUpdate, FollowState, NotificationPreferences } from "@/shared/following";
type Rpc=(args?:{query?:Record<string,string>;json?:unknown},options?:{headers?:Record<string,string>;init:RequestInit})=>Promise<Response>;
type Node={ [key:string]:unknown };
type FollowerQuery = { cursor?: string; q?: string; filter?: FollowerFilter };
export function followingApi(api:ApiClient) {
 function request(method:string,path:string,body?:unknown,query:Record<string,string>={},actorId?:string) {
  let node=api as unknown as Node;
  for(const part of ["api","v1","me","following",...path.split("/").filter(Boolean)])node=node[part] as Node;
  return (node[`$${method}`] as Rpc)({query,...(body!==undefined?{json:body}:{})},{
    init:{cache:"no-store"},
    headers:{...(method!=="get"?{"content-type":"application/json"}:{}),...(actorId?{"X-AstroDX-Actor":actorId}:{})},
  });
 }
 async function call<T>(...args: Parameters<typeof request>): Promise<T> {
  return await okJson(await request(...args)) as T;
 }
 return {state:(id:string)=>call<FollowState>("get",`authors/${encodeURIComponent(id)}`),
  set:(id:string,input:FollowInput,actorId?:string)=>call<FollowState>("put",`authors/${encodeURIComponent(id)}`,input,undefined,actorId),
  list:(cursor?:string)=>call<FollowingPage<FollowingItem>>("get","",undefined,cursor?{cursor}:{}),
  feed:(cursor?:string)=>call<FollowingPage<FollowingUpdate>>("get","feed",undefined,cursor?{cursor}:{}),
  removeFollower: async (publicId: string, actorId: string) => expectOk(await request("delete", `followers/${encodeURIComponent(publicId)}`, undefined, undefined, actorId)),
  blocks: (cursor?: string) => call<FollowingPage<BlockedAccountItem>>("get", "blocks", undefined, cursor ? { cursor } : {}),
  blockState: (publicId: string, actorId: string) => call<{ blocked: boolean }>("get", `blocks/${encodeURIComponent(publicId)}`, undefined, undefined, actorId),
  setBlock: async (publicId: string, blocked: boolean, actorId: string) => expectOk(await request("put", `blocks/${encodeURIComponent(publicId)}`, { blocked }, undefined, actorId)),
  notificationPreferences: () => call<NotificationPreferences>("get", "notification-preferences"),
  setNotificationPreferences: (input: NotificationPreferences, actorId: string) => call<NotificationPreferences>("put", "notification-preferences", input, undefined, actorId),
  followers:({cursor,q,filter}:FollowerQuery={})=>call<FollowersPage>("get","followers",undefined,{
    ...(cursor?{cursor}:{}),...(q?{q}:{}),...(filter?{filter}:{}),
  })};
}
