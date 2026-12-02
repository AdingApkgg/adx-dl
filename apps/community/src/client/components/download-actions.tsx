import { MotionSurface, MotionSuccess } from "./motion-ui";
import {downloadPlan} from "../downloads/transfer";
import {Button} from "@/client/components/ui/button";
import { ProgressBar } from "@fluentui/react-components";
import {useId,useState} from "react";
import { ChevronDownIcon, DownloadIcon, HistoryIcon } from "@/client/components/ui/icons";
import {Link,useLocation} from "react-router";
import {m} from "@/paraglide/messages.js";
import {getLocale,localizeHref,deLocalizeHref} from "@/paraglide/runtime.js";
import {downloadQueueView} from "../downloads/presentation";
import {mainSiteHref} from "../lib/locale-href";
import {useDownloads} from "../downloads/provider";
export function DownloadAddButton({publicIds,label}:{publicIds:string[];label?:string}){const downloads=useDownloads(),[busy,setBusy]=useState(false),[failure,setFailure]=useState(false),[added,setAdded]=useState(false),[preview,setPreview]=useState<{scope:string;ids:string[];items:import('@/shared/downloads').DownloadPlanItem[];totalBytes:number}|null>(null);if(!downloads)return null;const current=preview?.scope===downloads.snapshot.scope&&preview.ids.join(',')===publicIds.join(',')?preview:null;
 async function prepare(){if(!downloads?.snapshot.scope)return;const scope=downloads.snapshot.scope;setBusy(true);setFailure(false);setAdded(false);try{const plan=await downloadPlan(publicIds);setPreview({scope,ids:[...publicIds],...plan});}catch{setFailure(true);}finally{setBusy(false);}}
 async function confirm(){if(!downloads||!current)return;setBusy(true);setFailure(false);try{const ok=await downloads.store.enqueue(current.ids,'files',{expectedPlan:current.items});setAdded(ok!==false);setPreview(null);}catch{setFailure(true);}finally{setBusy(false);}}
 return <div className="space-y-2"><Button variant="outline" className="min-h-11" disabled={busy||!downloads.snapshot.scope||!publicIds.length||publicIds.length>50} onClick={()=>void prepare()}>{label??m.download_add()}</Button>{current?<MotionSurface className="space-y-2 rounded-lg border p-3"><p className="text-sm">{m.download_plan_summary({count:String(current.items.length),bytes:(current.totalBytes/1024/1024).toFixed(2)})}</p><p className="text-xs text-muted-foreground">{m.download_plan_hint()}</p><div className="community-toolbar"><Button className="min-h-11" disabled={busy} onClick={()=>void confirm()}>{m.download_confirm()}</Button><Button variant="ghost" className="min-h-11" disabled={busy} onClick={()=>setPreview(null)}>{m.ui_download_cancel_plan()}</Button></div></MotionSurface>:null}{publicIds.length>50?<p className="text-sm">{m.download_batch_limit()}</p>:null}{failure?<p role="alert">{m.download_failed()}</p>:null}{added?<Link className="inline-flex items-center gap-2 text-sm underline" to={localizeHref('/downloads')}><MotionSuccess/>{m.download_view_queue()}</Link>:null}</div>;
}
export function DownloadImportGuideLink() {
 return <a className="community-inline-action" href={mainSiteHref("/guide#import",getLocale())}>{m.ui_download_import_guide()}</a>;
}

export function DownloadDock(){
 const downloads=useDownloads();
 const path=deLocalizeHref(useLocation().pathname).replace(/\/$/,"");
 const [collapsed,setCollapsed]=useState(false);
 const id=useId();
 if(!downloads || (!downloads.snapshot.jobs.length && !downloads.snapshot.history.length) || path==="/downloads") return null;
 const {jobs,history}=downloads.snapshot,queue=downloadQueueView(jobs);
 const expanded=jobs.length>0&&!collapsed;
 return <MotionSurface as="aside" tone="dock" aria-label={m.download_title()} className="community-download-dock">
   <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
     <Link className="inline-flex min-h-11 items-center gap-2 break-words font-medium underline-offset-4 hover:underline" to={`${localizeHref("/downloads")}${jobs.length ? "" : "#download-history"}`}>
       {jobs.length ? <DownloadIcon className="size-4 shrink-0" aria-hidden="true" /> : <HistoryIcon className="size-4 shrink-0" aria-hidden="true" />}
       {jobs.length ? m.download_queue_count({count:String(jobs.length)}) : m.download_history()}
     </Link>
     {jobs.length && history.length ? <Link className="community-inline-action" to={`${localizeHref("/downloads")}#download-history`}>{m.download_history()}</Link> : null}
   </div>
   {jobs.length ? <Button type="button" variant="ghost" size="icon" className="size-11" aria-controls={id} aria-expanded={expanded}
     aria-label={expanded?m.ui_download_dock_collapse():m.ui_download_dock_expand()} onClick={()=>setCollapsed(!collapsed)}>
     <ChevronDownIcon aria-hidden="true" className={expanded ? "rotate-180" : undefined} />
   </Button> : null}
   {jobs.length ? <div id={id} hidden={!expanded} className="basis-full space-y-2">
     <div className="flex flex-wrap items-center justify-between gap-2">
       <p className="text-xs text-muted-foreground">{m.ui_download_dock_summary({active:String(queue.active),ready:String(queue.ready)})}</p>
       {queue.active ? <Button variant="outline" className="min-h-11" onClick={()=>downloads.store.pauseAll()}>{m.download_pause_all()}</Button> : null}
     </div>
     {queue.active ? <ProgressBar thickness="large" aria-label={m.ui_download_overall_progress()} max={queue.total || 1} value={queue.received} /> : null}
   </div> : null}
 </MotionSurface>;
}
