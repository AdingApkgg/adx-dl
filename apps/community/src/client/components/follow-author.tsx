import { Checkbox } from "@/client/components/ui/form-controls";
import { Alert } from "@/client/components/ui/alert";
import { Button } from "@/client/components/ui/button";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useLocation } from "react-router";
import { m } from "@/paraglide/messages.js";
import { localizeHref } from "@/paraglide/runtime.js";
import type { FollowState } from "@/shared/following";
import { getBrowserApi, getRenderApi } from "../lib/browser";
import { loginHref } from "../lib/require-user";
import { followingApi } from "../queries/following";
import { meQuery } from "../queries/me";
import { useDiscussionTask } from "./discussion-ui";
export function FollowAuthor({ publicId, quiet = false }: { publicId: string; quiet?: boolean }) {
 const {data:me}=useQuery(meQuery(getRenderApi())),location=useLocation();
 const active=me?.status==="active"&&me.publicId!==publicId;
 const relation=useQuery({queryKey:["following","state",me?.id,publicId],enabled:active,staleTime:0,gcTime:0,queryFn:()=>followingApi(getRenderApi()).state(publicId)});
 if(me===undefined)return null;
 const variant = quiet ? "ghost" : "outline";
 if(!me)return <Button variant={variant} size="sm" asChild><Link to={loginHref(location.pathname+location.search)}>{m.following_follow()}</Link></Button>;
 if(me.status!=="active")return null;
 if(me.publicId===publicId)return <Button variant={variant} size="sm" asChild><Link to={localizeHref("/me/following")}>{m.following_manage()}</Link></Button>;
 if(relation.isError)return <div className="space-y-2"><Alert variant="destructive">{m.following_load_failed()}</Alert><Button size="sm" variant={variant} onClick={()=>{void relation.refetch();}}>{m.following_retry()}</Button></div>;
 if(!relation.data)return <Button size="sm" variant={variant} disabled aria-busy>{m.following_loading()}</Button>;
 return <FollowControls key={`${me.id}/${publicId}`} publicId={publicId} state={relation.data} onChanged={()=>{void relation.refetch();}} quiet={quiet}/>;
}
export function FollowControls({ publicId, state, onChanged, quiet = false }: { publicId: string; state: FollowState; onChanged: () => void; quiet?: boolean }) {
 const task=useDiscussionTask(), queryClient=useQueryClient();
 async function save(following:boolean,notify:boolean) {
  if(await task.run(()=>followingApi(getBrowserApi()).set(publicId,{expectedRevision:state.revision,following,notify}))) {
   await queryClient.invalidateQueries({queryKey:["following"]});
   onChanged();
  }
 }
 const variant = quiet ? "ghost" : state.following ? "outline" : "default";
 return <div className="space-y-2"><div className="flex flex-wrap items-center gap-3"><Button size="sm" variant={variant} disabled={task.pending} onClick={()=>{void save(!state.following,false);}}>{state.following?m.following_unfollow():m.following_follow()}</Button>
  {state.following?<label className="inline-flex min-h-11 items-center gap-2 text-base"><Checkbox checked={state.notify} disabled={task.pending} onChange={event=>{void save(true,event.target.checked);}}/>{m.following_notify()}</label>:null}</div>{task.feedback}</div>;
}
