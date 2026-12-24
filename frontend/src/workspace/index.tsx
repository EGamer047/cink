import {useTourSample} from "../onboarding/tourSample";
import {displayTime} from "../dateFormat";
import { entryStatus, groupScanEntries, finalScanEntries } from "./entryStatus";
import CloseIcon from "../CloseIcon";
import { FeatureIcon } from "../FeatureIcon";
import { Modal } from "../Modal";
import { formatDate } from "../dateFormat";
import {readClockPreferences,saveClockPreferences,type ClockPreferences} from "../clockPreferences";
import type { Directory, Mount, Connection } from "../files/Directories";
import { createPortal } from "react-dom";
const getDisplayClock=()=>readClockPreferences()||{timezone:"UTC",clock_hours:"24",clock_date:"short"};
import "./parity.css";
import "./parity-overrides.css";
import "./search-storage.css";
import { schedule } from "./schedule";
import { apiRequest } from "../api"
import {useWorkspaceSession} from "../sessionContext"
import { SyncEditor } from "./SyncEditor"
import { SyncGuide, type GuideValues } from "./SyncGuide";
import { DependencyControl } from "./DependencyControl";
import { JobNoticeControl } from "./JobNoticeControl";
import { JobRevisions } from "./JobRevisions";
import { requestPageAction, listenPageAction } from "../pageActions"
import { notify } from "../notifications"
import { DashboardCharts, ChartTooltips, smoothPath } from "./DashboardCharts"
import { GlobalSearch, OperationsCenter, RecoveryBrowser, ConflictBrowser, AnalysisResults, FailureHelp, MonitorHealth, type JobHealth } from "./OperationsTools"
import { ConflictOutcomes } from "./ConflictOutcomes"
import { useEffect, useReducer, useRef, useState, type ReactNode } from "react"
import {HeaderTools} from "./HeaderTools";
import {arrowFocus,useKeyboardShortcuts} from "./useKeyboardShortcuts";
import {releasePresentation,withPresentationTimeout} from "../onboarding/presentation";
import { Box, Button, Flex, Heading, Text, Stack } from "@chakra-ui/react"

type Job = { id:string; name:string; enabled:boolean; sync_mode?:string; delete_extras?:boolean; next_run?:string; interval?:number; [key:string]:unknown }
type Run = { id:string; job_id:string; status:string; start:number|string }
type Status = { active:string[]; progress:Record<string,Record<string,unknown>>; timezone:string; traffic:number[] }
type DashboardData = { totals:Record<string,number>; buckets:Array<Record<string,number|string>>; files:number; skipped:number; recent:Run[] }
function confirmJob(title:string,message:string):Promise<boolean>{
 return new Promise(resolve=>{
  const dialog=document.createElement("dialog");dialog.className="react-modal";
  const header=document.createElement("header"),heading=document.createElement("h2"),close=document.createElement("button");
  heading.textContent=title;close.type="button";close.setAttribute("aria-label","Close dialog");
  const svg=document.createElementNS("http://www.w3.org/2000/svg","svg"),path=document.createElementNS("http://www.w3.org/2000/svg","path");
  for(const [key,value] of Object.entries({viewBox:"0 0 24 24",fill:"none",stroke:"currentColor","stroke-width":"1.9","stroke-linecap":"round","aria-hidden":"true"}))svg.setAttribute(key,value);
  path.setAttribute("d","M5 5l14 14M5 19 19 5");svg.append(path);close.append(svg);header.append(heading,close);
  const text=document.createElement("p");text.textContent=message;
  const footer=document.createElement("footer"),cancel=document.createElement("button"),confirm=document.createElement("button");
  cancel.textContent="Cancel";confirm.textContent="Confirm";confirm.className="primary";footer.append(cancel,confirm);
  dialog.append(header,text,footer);document.body.append(dialog);
  let accepted=false;close.onclick=cancel.onclick=()=>dialog.close();confirm.onclick=()=>{accepted=true;dialog.close()};
  dialog.addEventListener("close",()=>{dialog.remove();resolve(accepted)},{once:true});dialog.showModal();
 });
}
const pages = [["dashboard","Dashboard"],["sync","Sync operations"],["directories","Directories"],["sources","Sync sources"],["files","File manager"],["settings","Settings"]]
const icons:Record<string,string>={
 dashboard:"M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z",
 sync:"M21 10a9 9 0 0 0-16-4L3 9m0-6v6h6M3 14a9 9 0 0 0 16 4l2-3m0 6v-6h-6",
 directories:"M3 5h7l2 3h9v12H3zM3 11h18",
 sources:"M6 18a5 5 0 0 1 0-10 7 7 0 0 1 13 2 4 4 0 0 1 0 8H6",
 files:"M3 6h7l2 3h9v11H3zM7 14h10",
 settings:"M3 6h6m4 0h8M3 18h10m4 0h4M9 4h4v4H9zM13 16h4v4h-4z"
};
const request = apiRequest
function Icon({path,color}:{path:string;color?:string}) {
 return <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" style={color?{color}:undefined}><path d={path}/></svg>
}
export function WorkspaceShell({children,enabledPages=[]}:{children:ReactNode;enabledPages?:string[]}) {
 const [open,setOpen]=useState(false),[collapsed,setCollapsed]=useState(()=>localStorage.getItem("nav-collapsed")==="true");
 const [shortcutNavigating,setShortcutNavigating]=useState(false);
 useEffect(()=>{
  const update=(event:Event)=>setShortcutNavigating((event as CustomEvent<boolean>).detail);
  window.addEventListener("cink-shortcut-navigation-state",update);
  return()=>window.removeEventListener("cink-shortcut-navigation-state",update);
 },[]);

 const [mobile,setMobile]=useState(()=>matchMedia("(max-width:870px)").matches);
 const headerRef=useRef<HTMLElement>(null);
 useEffect(()=>{
  const header=headerRef.current,main=header?.parentElement;
  if(!header||!main)return;
  const measure=()=>main.style.setProperty("--workspace-header-height",header.getBoundingClientRect().height+"px");
  measure();const observer=new ResizeObserver(measure);observer.observe(header);
  return()=>{observer.disconnect();main.style.removeProperty("--workspace-header-height")};
 },[]);
 const menuButton=useRef<HTMLButtonElement>(null), closeButton=useRef<HTMLButtonElement>(null);
 const wasOpen=useRef(false);
 const [clock,setClock]=useState(new Date()),[theme,setTheme]=useState(()=>localStorage.getItem("theme")||"dark");
 const [clockConfig,setClockConfig]=useState<ClockPreferences|null>(readClockPreferences);
 const [online,setOnline]=useState<boolean|null>(null);
 const session=useWorkspaceSession();
 const version=session?.version||"";
 const role=session?.role;
 const [profile,setProfile]=useState<{avatar:{png?:string;seed?:string}|null;username?:string}>({avatar:session?.avatar||null,username:session?.username});
 useEffect(()=>{
  let live=true;
  const load=()=>{
   void request<{avatar?:{png?:string;seed?:string}|null;version?:string}>("settings")
    .then(settings=>{if(live)setProfile({avatar:settings.avatar||null,username:session?.username})}).catch(()=>{});
  };
  window.addEventListener("cink-profile-change",load);
  return()=>{live=false;window.removeEventListener("cink-profile-change",load)};
 },[session?.username]);

 useEffect(()=>{
  let live=true;
  const check=()=>{void request("status").then(()=>{if(live)setOnline(true)}).catch(()=>{if(live)setOnline(false)})};
  check();const timer=setInterval(check,8000);return()=>{live=false;clearInterval(timer)};
 },[]);
 useEffect(()=>{
  let live=true;
  const load=()=>{void request<ClockPreferences>("settings").then(v=>{if(live&&v.timezone){const next={timezone:v.timezone,clock_hours:v.clock_hours,clock_date:v.clock_date};setClockConfig(next);saveClockPreferences(next)}}).catch(()=>{})};
  load();window.addEventListener("focus",load);window.addEventListener("cink-settings-change",load);
  return()=>{live=false;window.removeEventListener("focus",load);window.removeEventListener("cink-settings-change",load)};
 },[])
 const [release,setRelease]=useState<{version:string;summary:string;changes:Record<string,string[]>}|null>(null);
 const [releaseGate,dispatchReleaseGate]=useReducer(releasePresentation,"checking");
 const releaseShown=useRef(false);
 useEffect(()=>{
  if(role!=="admin"){dispatchReleaseGate({type:"checked",unread:false});return}
  let live=true,timer:ReturnType<typeof setInterval>|undefined;
  void withPresentationTimeout(request<{version:string;unread:boolean;releases:Array<{version:string;summary:string;changes:Record<string,string[]>}>}>("changelog")).then(data=>{
   const current=data.releases.find(r=>r.version===data.version);
   if(!live)return;
   const viewingChangelog=location.pathname==="/ui/settings"&&location.hash==="#changelog";
   const unread=!!(data.unread&&current&&!releaseShown.current&&!viewingChangelog);
   dispatchReleaseGate({type:"checked",unread});
   if(!unread||!current)return;
   const show=()=>{if(!live||document.querySelector("dialog[open], .driver-active, .cink-tour-popover"))return;releaseShown.current=true;setRelease(current);dispatchReleaseGate({type:"opened"});if(timer)clearInterval(timer)};
   show();if(!releaseShown.current)timer=setInterval(show,500);
  }).catch(()=>{if(live)dispatchReleaseGate({type:"checked",unread:false})});
  return()=>{live=false;if(timer)clearInterval(timer)};
 },[role]);
 function closeRelease(view=false){
  if(!release)return;
  const version=release.version;setRelease(null);
  if(!view)dispatchReleaseGate({type:"closed"});
  void withPresentationTimeout(request("changelog/seen","POST",{version})).catch(e=>notify(e.message,"error")).finally(()=>{
   if(view)location.assign("/ui/settings#changelog");
  });
 }
 const current=location.pathname.split("/")[2]||"dashboard";
 useEffect(()=>{const t=setInterval(()=>setClock(new Date()),1000);const sync=()=>setTheme(localStorage.getItem("theme")||"dark");window.addEventListener("cink-theme-change",sync);return()=>{clearInterval(t);window.removeEventListener("cink-theme-change",sync)}},[]);
 useEffect(()=>{
  const media=matchMedia("(max-width:870px)");
  const resize=()=>{setMobile(media.matches);setOpen(false)};
  media.addEventListener("change",resize);return()=>media.removeEventListener("change",resize);
 },[]);
 useEffect(()=>{
  if(!open){if(wasOpen.current)menuButton.current?.focus();wasOpen.current=false;return}
  wasOpen.current=true;
  closeButton.current?.focus();
  const escape=(e:KeyboardEvent)=>{if(e.key==="Escape"){setOpen(false);menuButton.current?.focus()}};
  window.addEventListener("keydown",escape);return()=>window.removeEventListener("keydown",escape);
 },[open]);
 function menu(){if(matchMedia("(max-width:870px)").matches)setOpen(true);else{localStorage.setItem("nav-collapsed",String(!collapsed));setCollapsed(!collapsed)}}
 const shortcuts=useKeyboardShortcuts({role,enabledPages,current,toggleSidebar:menu});
 const title=current==="users"?"User management":pages.find(p=>p[0]===current)?.[1]||"Dashboard";
 return <div className={"cink-react"+(collapsed?" nav-collapsed":"")}>
  <aside id="side" className={open?"open":""}><header><img src="/static/cink.svg" width="38" alt=""/><span className="brand-label">Cink</span><button ref={closeButton} id="closeMenu" aria-label="Close navigation" onClick={()=>{setOpen(false);menuButton.current?.focus()}}><CloseIcon/></button></header>
   <nav aria-label="Workspace" onKeyDown={e=>arrowFocus(e,"a[href]")}>{[0,1,2,3,4,5].map(i=>{const [id,label]=pages[i];if(role==="general"&&["directories","sources"].includes(id))return null;return <a key={id} href={"/ui/"+id+(id==="settings"&&role!=="admin"?"#profile":"")} title={label} aria-label={label} aria-current={current===id?"page":undefined}><Icon path={icons[id]}/><span className="nav-label">{label}</span></a>})}{role==="admin"&&<a className="nav-subitem" href="/ui/users" aria-current={current==="users"?"page":undefined} title="User management"><Icon path="M16 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2m14-6a4 4 0 0 1 4 4v2M14 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0m3-4a4 4 0 0 1 0 8"/><span className="nav-label">User management</span></a>}</nav>
   <footer><span id="health" role="status" style={{color:online===false?"var(--red)":online?"var(--mint)":"var(--soft)"}}>{online===false?"Offline":online?"Server online":"Connecting..."}</span><small id="zone">{clockConfig?.timezone||"Loading time zone…"}</small>{version&&<small>Cink v{version}</small>}</footer>
  </aside>
  {open&&<div id="shade" onClick={()=>{setOpen(false);menuButton.current?.focus()}}/>}
  {release&&<Modal title={"What\u2019s new in Cink "+release.version} onClose={()=>closeRelease()}><div className="whats-new-content"><p>{release.summary}</p><ul>{Object.values(release.changes||{}).flat().slice(0,4).map((item,i)=><li key={i}>{item}</li>)}</ul></div><footer className="whats-new-footer"><button onClick={()=>closeRelease(true)}>View full changelog</button><button className="primary" onClick={()=>closeRelease()}>Got it</button></footer></Modal>}
  <ChartTooltips/><main inert={open&&mobile}><header ref={headerRef} className="workspace-header"><button data-tour="navigation" ref={menuButton} id="menu" aria-label="Open navigation" aria-controls="side" aria-expanded={mobile?open:!collapsed} onClick={menu}><Icon path="M3 6h18M3 12h18M3 18h18"/></button>
   <h1 data-tour={["sync","directories","sources","files"].includes(current)?current+"-overview":undefined}>{title}</h1>{clockConfig&&<time dateTime={clock.toISOString()} title={clockConfig.timezone}>{formatDate(clock,clockConfig.timezone,clockConfig.clock_hours,clockConfig.clock_date)}</time>}
   <GlobalSearch enabledPages={enabledPages} hideTrigger/>
   <HeaderTools page={current} username={profile.username} role={role} automaticEnabled={releaseGate==="ready"&&!shortcutNavigating} theme={theme} avatar={profile.avatar} onConfigure={shortcuts.open} searchBinding={shortcuts.searchBinding}/>
   {current==="sync"&&<Button data-tour="sync-create" className="primary source-header-action" variant="solid" onClick={()=>requestPageAction("cink-new-sync")}><Icon path="M5 12h14M12 5v14"/>New sync job</Button>}
   {current==="directories"&&<Button data-shortcut="add-directory" data-tour="directory-create" className="primary source-header-action" variant="solid" onClick={()=>requestPageAction("cink-add-directory")}><Icon path="M5 12h14M12 5v14"/>Add directory</Button>}
   {current==="sources"&&<Button data-shortcut="add-source" data-tour="source-create" className="primary source-header-action" variant="solid" onClick={()=>requestPageAction("cink-add-source")}><Icon path="M5 12h14M12 5v14"/>Add source</Button>}
  </header><div id="view">{children}</div>{shortcuts.dialog}</main>
 </div>
}
function Card({children,id}:{children:ReactNode;id?:string}) {return <article id={id}>{children}</article>}
function useWorkspace() {
 const [jobs,setJobs]=useState<Job[]>([]),[status,setStatus]=useState<Status>({active:[],progress:{},timezone:"UTC",traffic:[]}),[error,setError]=useState("")
 const refresh=()=>Promise.all([request<Job[]>("jobs"),request<Status>("status")]).then(([j,s])=>{setJobs(j);setStatus(s);setError("")}).catch(e=>setError(e.message))
 useEffect(()=>{void refresh();const t=setInterval(()=>void refresh(),5000);return()=>clearInterval(t)},[])
 async function action(job:Job,kind:string) {
  if(job.delete_extras&&(kind==="run"||kind==="toggle"&&!job.enabled)){
   if(!await confirmJob(kind==="run"?"Run mirror?":"Enable scheduled mirror?","Mirror moves destination-only files in "+String(job.dest_path||"/")+" to .cink-trash. Use Analyze to preview removals."))return false;
  }
  if(kind==="reset"&&!await confirmJob("Reset state","Forget tracked file versions? Destination edits may no longer be recognized on the next sync."))return false;
  if(kind==="delete"&&!await confirmJob("Delete sync job","Delete "+job.name+" and its saved sync state? Files will remain."))return false;
  try{
   if(kind==="toggle")await request("jobs/"+job.id,"PUT",{...job,enabled:!job.enabled})
   else if(kind==="delete")await request("jobs/"+job.id,"DELETE")
   else await request("jobs/"+job.id+"/"+(kind==="analyze"?"run?analyze=true":kind),"POST")
   notify(({run:"Sync requested.",analyze:"Analysis requested.",cancel:"Stopping the run.",duplicate:"Sync job duplicated. Its schedule is paused.",reset:"Sync state reset.",toggle:job.enabled?"Automatic sync paused.":"Automatic sync enabled.",delete:"Sync job deleted."} as Record<string,string>)[kind]||"Sync job action requested.",kind==="cancel"?"warning":"success");await refresh();return true
  }catch(e){setError((e as Error).message);notify("Sync job action failed.","error");return false}
 }
 return {jobs,status,error,action,refresh}
}
export function Dashboard() {
 const {jobs,status,error,action}=useWorkspace()
 const [progressView,setProgressView]=useState<{job:Job;progress?:Record<string,unknown>}|null>(null);
 const openProgress=(job:Job)=>setProgressView({job,progress:status.progress[job.id]});
 const [showManual,setShowManual]=useState(false)
 const [health,setHealth]=useState<JobHealth[]>([]),[healthError,setHealthError]=useState("");
 const [available,setAvailable]=useState({recovery:false,conflicts:false});
 useEffect(()=>{let live=true;const load=()=>void request<typeof available>("operations/availability")
  .then(v=>{if(live)setAvailable(v)}).catch(()=>{if(live)setAvailable({recovery:false,conflicts:false})});
  load();const timer=setInterval(load,30000);return()=>{live=false;clearInterval(timer)}},[]);
 useEffect(()=>{let live=true;const load=()=>{void request<JobHealth[]>("operations/health").then(h=>{if(live){setHealth(h);setHealthError("")}}).catch(e=>{if(live)setHealthError(e.message)})};load();const timer=setInterval(load,15000);return()=>{live=false;clearInterval(timer)}},[]);
 const [clockConfig,setClockConfig]=useState({clock_hours:"24",clock_date:"short"})
 useEffect(()=>{void request<{dashboard_show_manual?:boolean;clock_hours:string;clock_date:string}>("settings").then(v=>{setShowManual(!!v.dashboard_show_manual);setClockConfig(v)}).catch(()=>{})},[])
 const [period,setPeriod]=useState<"today"|"week">("today"),[data,setData]=useState<DashboardData|null>(null),[failure,setFailure]=useState("")
 useEffect(()=>{let live=true;const load=()=>request<DashboardData>("dashboard?period="+period).then(d=>{if(live){setData(d);setFailure("")}}).catch(e=>{if(live)setFailure(e.message)});void load();const t=setInterval(()=>void load(),10000);return()=>{live=false;clearInterval(t)}},[period])
 return <div className="stack dashboard-cards">
  {(error||failure)&&<Text color="fg.error" role="alert">{error||failure}</Text>}
  <section data-tour="dashboard-intro" className="stack dashboard-intro" aria-label="Dashboard overview">
  <Flex data-tour="dashboard-overview" justify="space-between" align="center" wrap="wrap" gap="3"><Box><Heading size="lg">Sync overview</Heading><Text color="fg.muted">{status.timezone} · By start time</Text></Box>
  <div className="tabs" aria-label="Dashboard period">{(["today","week"] as const).map(p=><button key={p} type="button" data-shortcut={"dashboard-"+p} aria-pressed={period===p} onClick={()=>setPeriod(p)}>{p==="today"?"Today":"7 days"}</button>)}</div></Flex>
  <div data-tour="dashboard-stats" className="stats">{[["Sync jobs",jobs.length],["In progress",status.active.length],["Succeeded",data?.totals.success??0],["Failed",data?.totals.error??0]].map(([label,n],i)=><article className="stat" key={label}><span className="tint" style={{color:["var(--blue)","var(--purple)","var(--mint)","var(--red)"][i]}}><Icon path={[icons.sync,"M2 12h5l3-8 4 16 3-8h5",statusIcons.success[1],statusIcons.error[1]][i]}/></span><div><p>{label}</p><strong>{n}</strong></div></article>)}</div>
  </section>

  {health.some(h=>h.state==="attention")&&<article><header><h2>Jobs needing attention</h2></header>
   {health.filter(h=>h.state==="attention").map(h=><div className="line attention-job" key={h.id}><span className="tint" style={{color:"var(--red)"}}><Icon path={statusIcons.error[1]}/></span><div className="grow"><b>{h.name}</b><small>{h.consecutive_failures} consecutive failed or interrupted run(s)</small></div><a className="attention-action" href={"/ui/sync?job="+encodeURIComponent(h.id)}><Icon path={infoIcon}/>View job</a></div>)}
  </article>}
  {healthError&&<Text color="fg.error" role="alert">{healthError}</Text>}
  {!!status.active.length&&<article className="dashboard-active"><header><h2>In progress</h2></header>{jobs.filter(j=>status.active.includes(j.id)).sort((a,b)=>Number(status.progress[a.id]?.start||0)-Number(status.progress[b.id]?.start||0)).map((j,i)=>{
   const p=status.progress[j.id],total=Number(p?.bytes_planned||0),done=Number(p?.bytes_done||0),percent=total?Math.min(100,100*done/total):0;
   const elapsed=p?.start?Math.max(0,Date.now()/1000-Number(p.start)):p?.elapsed;
   return <div className="line dashboard-active-row" key={j.id}><span className="tint" style={{color:"var(--purple)"}}><Icon path="M2 12h5l3-8 4 16 3-8h5"/></span>
    <div className="grow"><b><span className="run-number">{i+1}</span> {j.name}</b><small>{String(p?.mode||"Sync")} · {String(p?.phase||"Starting")}</small>
    <small>⏱ {duration(elapsed)} · ↓ {bytes(p?.speed==null?null:Number(p.speed))}/s</small>
    <div className="dashboard-transfer"><small>{total?`${bytes(done)} / ${bytes(total)} · ${percent.toFixed(0)}%`:"Waiting for transfer plan"}</small><TransferBar value={percent} moving label="Download progress"/></div></div>
    <button className="progress-button" onClick={()=>openProgress(j)}><Icon path={infoIcon}/>Progress</button></div>
  })}</article>}
  <ResourceMetrics traffic={status.traffic}/>
  <div className="grid">
   <DashboardCharts buckets={data?.buckets??[]} totals={data?.totals??{}} files={data?.files??0} skipped={data?.skipped??0} weekly={period==="week"}/>
</div>
  <div className="grid">
   <Card><header data-tour="dashboard-activity" className="recent-activity-header"><h2>Recent activity</h2><div className="dashboard-operations">
    <OperationsCenter/>
    {available.recovery&&<RecoveryBrowser/>}{available.conflicts&&<ConflictBrowser/>}
   </div></header>
   {data?.recent?.slice(0,5).map(r=><div className="line" key={r.id}><span className="tint" style={{color:r.status==="error"?"var(--red)":r.status==="interrupted"?"var(--blue)":r.status==="success"?"var(--mint)":r.status==="analyzed"?"var(--purple)":"var(--gold)"}}><Icon path={r.status==="success"?"M21 12a9 9 0 1 0-18 0 9 9 0 0 0 18 0M8 12l3 3 5-6":r.status==="cancelled"?"M21 12a9 9 0 1 0-18 0 9 9 0 0 0 18 0M12 6v6l4 2":r.status==="error"||r.status==="interrupted"?"M21 12a9 9 0 1 0-18 0 9 9 0 0 0 18 0M12 7v6m0 3v.1":"M2 12h5l3-8 4 16 3-8h5"}/></span><div className="grow"><b>{jobs.find(j=>j.id===r.job_id)?.name??r.job_id}</b><small>{stampRun(r.start,status.timezone,clockConfig.clock_hours,clockConfig.clock_date)}</small></div><RunDetails id={r.id} label={runLabel(r.status)}/></div>)}
   {!data?.recent?.length&&<div className="empty"><b>No recent activity</b><p>Run a sync or analysis to see results.</p></div>}</Card>
   <Card><header><h2>{showManual?"Sync Jobs":"Schedules"}</h2><a className="link" href="/ui/sync">View jobs</a></header>
   {jobs.filter(j=>showManual||j.enabled&&Boolean(j.cron||j.interval)).slice(0,5).map(j=><div className="line dashboard-job" key={j.id}>
    <span className="tint" style={{color:"var(--blue)"}}><Icon path={j.cron||j.interval?"M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18M12 7v5l4 2":icons.sync}/></span>
    <div className="grow"><b>{j.name}</b><small>{scheduleLabel(j)}</small></div>
    <div className="dashboard-job-actions">
    {(status.active.includes(j.id)?[["Progress","progress",infoIcon],["Stop sync","cancel","M6 6h12v12H6z"]]:[["Run sync","run","M7 4l14 8-14 8z"],["Run analysis","analyze","M4 19h16M6 15V9m6 6V4m6 11V7"]]).map(([label,kind,path])=><button key={kind} className="icon-action" data-action={kind} aria-label={label} title={label} onClick={()=>kind==="progress"?openProgress(j):void action(j,kind)}><Icon path={path}/></button>)}
    <JobDetails job={j}/></div>
   </div>)}
   {!jobs.some(j=>showManual||j.enabled&&Boolean(j.cron||j.interval))&&<div className="empty"><b>No active schedules</b><p>Enabled schedules appear here.</p></div>}</Card></div>
 {progressView&&<ProgressDetails job={progressView.job} progress={progressView.progress} autoOpen onClose={()=>setProgressView(null)}/>}
 </div>
}
export function SyncPage() {
 const tourSample=useTourSample();
 const {jobs,status,error,action,refresh}=useWorkspace()
 const [locations,setLocations]=useState<{directories:Directory[];mounts:Mount[];sources:Connection[]}>({directories:[],mounts:[],sources:[]});
 const [locationError,setLocationError]=useState("");
 useEffect(()=>{let live=true;void Promise.all([request<Directory[]>("directories"),request<Mount[]>("mounts"),request<Connection[]>("connections")]).then(([directories,mounts,sources])=>{
  if(![directories,mounts,sources].every(Array.isArray))throw Error("Sync folder information could not be loaded.");
  if(live){setLocations({directories,mounts,sources});setLocationError("")}
 }).catch(e=>{if(live)setLocationError(e.message||"Sync folder information could not be loaded.")});return()=>{live=false}},[jobs.length]);
 const [editor,setEditor]=useState<Job|null|undefined>(undefined)
 const [guiding,setGuiding]=useState(false),[initial,setInitial]=useState<GuideValues|undefined>();
 const [detail,setDetail]=useState(()=>new URLSearchParams(location.search).get("job"))
 const [selectedRun,setSelectedRun]=useState(()=>new URLSearchParams(location.search).get("run"))
 function closeDetail(){setDetail(null);if(location.search){history.replaceState(null,"",location.pathname)}}
 useEffect(()=>listenPageAction("cink-new-sync",()=>setGuiding(true)),[])
 useEffect(()=>{
  const handle=(event:Event)=>{
   const key=(event as CustomEvent<string>).detail;
   const row=document.activeElement?.closest<HTMLElement>("[data-job-shortcut-id]");
   const id=row?.dataset.jobShortcutId;
   if(!id){notify("Focus a sync job first.","error");return}
   setDetail(id);
   if(key==="details")return;
   let tries=0;
   const focus=()=>{
    const button=document.querySelector<HTMLElement>(`.job-detail-dialog[open] [data-action="${key}"]`);
    if(button)button.focus();else if(++tries<20)setTimeout(focus,50);
    else notify("This action is unavailable for the focused job.","error");
   };
   focus();
  };
  window.addEventListener("cink-job-shortcut",handle);
  return()=>window.removeEventListener("cink-job-shortcut",handle);
 },[])
 const exampleJob:Job={id:"tour-job",name:"Weekly media backup",enabled:false,sync_mode:"one_way",source_directory:"tour-src",dest_directory:"tour-dst",source_mount:"media",dest_mount:"downloads",source_path:"archive",dest_path:"backup"};
 const exampleLocations:Locations={directories:[{id:"tour-src",name:"Media archive",mount:"media",connection_id:null,path:"archive"},{id:"tour-dst",name:"Backup folder",mount:"downloads",connection_id:null,path:"backup"}],mounts:[],sources:[]};
 const showExample=tourSample==="sync-row"&&!jobs.length;
 const renderJob=(j:Job,example=false)=><div key={j.id} className="jobs-row" tabIndex={example?undefined:0} data-job-shortcut-id={j.id} data-tour-example={example||undefined} inert={example||undefined}><div className="job-overview"><b>{j.name}</b><small>{j.sync_mode==="two_way"?"Two-way":j.delete_extras?"Mirror":"One-way"} · {!example&&status.active.includes(j.id)?"In progress":"Idle"}</small>
 <div className="job-schedule"><Icon path={clockIcon}/><span>{j.cron||j.interval?scheduleLabel(j):"Manual run"}</span></div>
 {j.next_run&&<small>Next · {stampRun(j.next_run,getDisplayClock().timezone,getDisplayClock().clock_hours,getDisplayClock().clock_date)}</small>}</div>
 <div className="job-path folder-pair"><JobFolder job={j} side="source" locations={example?exampleLocations:locations}/><span className="folder-direction" role="img" aria-label={j.sync_mode==="two_way"?"Both directions":"To"}><Icon path={j.sync_mode==="two_way"?modeIcon:"M5 12h14m-6-6 6 6-6 6"}/></span><JobFolder job={j} side="dest" locations={example?exampleLocations:locations}/></div>
 <div className="job-actions grouped-actions"><JobActionGroup job={j} active={!example&&status.active.includes(j.id)} action={example?async()=>false:action} progress={status.progress[j.id]} onEdit={()=>{if(!example)setEditor(j)}} onDetails={()=>{if(!example)setDetail(j.id)}}/></div></div>;
 return <div className="stack">{(error||locationError)&&<Text role="alert" color="fg.error">{error||locationError}</Text>}
 {selectedRun&&<RunDetails id={selectedRun} label="Run details" autoOpen onClose={()=>{setSelectedRun(null);history.replaceState(null,"",location.pathname)}}/>}

 {guiding&&<SyncGuide onClose={()=>setGuiding(false)} onSaved={()=>void refresh()} onDirect={()=>{setGuiding(false);setInitial(undefined);setEditor(null)}} onContinue={v=>{setInitial(v);setGuiding(false);setEditor(null)}}/>}
 {editor!==undefined&&<SyncEditor key={editor?.id??"new"} job={editor} initial={editor?undefined:initial} timezone={getDisplayClock().timezone} onClose={()=>{setEditor(undefined);setInitial(undefined)}} onSaved={()=>void refresh()}/>}
 {detail&&jobs.find(j=>j.id===detail)&&<JobDetailDialog job={jobs.find(j=>j.id===detail)!} locations={locations} active={status.active.includes(detail)} progress={status.progress[detail]} action={action} onClose={closeDetail} onEdit={()=>{setEditor(jobs.find(j=>j.id===detail)!);closeDetail()}}/>}
 <article data-tour="sync-jobs"><header><Heading size="lg">Sync jobs</Heading><HistoryButton/></header>
 {(jobs.length||showExample)?<div className="jobs-table"><div className="jobs-heading"><span>Sync job</span><span>Folders</span><span className="action-headings"><span>Sync</span><span>Manage</span></span></div>
 {showExample?renderJob(exampleJob,true):jobs.map(j=>renderJob(j))}</div>:<div className="empty"><b>No sync jobs yet</b><p>Choose New sync job to connect two directories.</p></div>}</article></div>
}


function bytes(n:number|null|undefined) {
 if(n==null)return "Unavailable"
 const units=["B","KiB","MiB","GiB","TiB"]
 let i=0
 while(n>=1024&&i<units.length-1){n/=1024;i++}
 return n.toFixed(i?1:0)+" "+units[i]
}
function ResourceMetrics({traffic}:{traffic:number[]}) {
 const rates=traffic.map((_,i)=>traffic.slice(Math.max(0,i-4),i+1).reduce((a,b)=>a+b,0)/Math.min(5,i+1))
 const max=Math.max(1,...rates)
 const path=smoothPath(rates.map((v,i)=>[100*i/Math.max(1,rates.length-1),95-85*v/max]))
 const unit=max>=1048576?1048576:1024,unitLabel=unit===1024?"KiB/s":"MiB/s";
 return <Stack gap="4"><Card id="network-chart"><Flex justify="space-between" align="center"><Box><Heading size="md">Transfer speed</Heading><Text color="fg.muted">All active sync payloads · 5-second average</Text></Box><Text fontWeight="bold">{((rates[rates.length-1]||0)/unit).toFixed(2)} {unitLabel}</Text></Flex>
 <div className="network-plot"><svg viewBox="0 0 100 100" preserveAspectRatio="none" role="img" aria-label="Transfer speed over the last 60 seconds" style={{width:"100%",height:"100%"}}><defs><linearGradient id="react-network-fill" x1="0" y1="0" x2="0" y2="1"><stop stopColor="var(--mint)" stopOpacity=".36"/><stop offset="1" stopColor="var(--mint)" stopOpacity=".02"/></linearGradient></defs><path d="M0 10H100 M0 52H100 M0 95H100" stroke="var(--edge)" strokeWidth=".5" fill="none"/><path d={path+" L100 95 L0 95 Z"} fill="url(#react-network-fill)"/><path d={path} stroke="var(--mint)" strokeWidth="2.5" vectorEffect="non-scaling-stroke" fill="none"/>{rates.map((v,i)=><rect key={i} x={i*100/rates.length} y="0" width={100/rates.length} height="100" fill="transparent" tabIndex={0} data-chart-tip={displayTime(new Date(Date.now()-(rates.length-1-i)*1000))+" · "+bytes(v)+"/s"}/>) }</svg></div><div className="row" style={{justifyContent:"space-between"}}><small>60s ago</small><small>Peak {(max===1?0:max/unit).toFixed(2)} {unitLabel}</small><small>Now</small></div></Card>
</Stack>
}


function RunLogDialog({runId,jobId,onClose}:{runId?:string;jobId?:string;onClose:()=>void}){
 const [runs,setRuns]=useState<Run[]>([]),[selected,setSelected]=useState(runId||"");
 const [run,setRun]=useState<Record<string,unknown>|null>(null),[error,setError]=useState(""),[loadingRuns,setLoadingRuns]=useState(!!jobId);
 useEffect(()=>{if(!jobId)return;let live=true;void request<Run[]>("runs?job_id="+encodeURIComponent(jobId)).then(r=>{
  if(live){setRuns(r);setSelected(r[0]?.id||"")}
 }).catch(e=>{if(live)setError(e.message)}).finally(()=>{if(live)setLoadingRuns(false)});return()=>{live=false}},[jobId]);
 useEffect(()=>{if(!jobId||!runs.some(r=>["running","queued","pending"].includes(r.status)))return;
  let live=true,inFlight=false;
  const timer=setInterval(()=>{if(inFlight)return;inFlight=true;
   void request<Run[]>("runs?job_id="+encodeURIComponent(jobId)).then(rows=>{if(live)setRuns(rows)})
    .catch(()=>{/* selected run reports request errors */}).finally(()=>{inFlight=false});
  },2000);
  return()=>{live=false;clearInterval(timer)};
 },[jobId,runs]);
 useEffect(()=>{if(!selected)return;let live=true,inFlight=false;setRun(null);setError("");
  const refresh=async()=>{if(inFlight)return;inFlight=true;
   try{const r=await request<Record<string,unknown>>("runs/"+encodeURIComponent(selected));if(!live)return;
    setRun(r);setRuns(rows=>rows.map(row=>row.id===selected?{...row,status:String(r.status)}:row));
    if(!["running","queued","pending"].includes(String(r.status)))clearInterval(timer);
   }catch(e){if(live)setError((e as Error).message)}finally{inFlight=false}
  };
  const timer=setInterval(()=>void refresh(),2000);void refresh();
  return()=>{live=false;clearInterval(timer)};
 },[selected]);
 let summary:Record<string,unknown>={};
 try{if(run?.summary)summary=typeof run.summary==="string"?JSON.parse(run.summary):run.summary as Record<string,unknown>}catch{/* unavailable summary */}
 const progress=summary.progress as Record<string,unknown>|undefined;
 return <Modal title="Run log" wide onClose={onClose}><div className="run-log-dialog-content">
  {jobId&&runs.length>0&&<label>Run<select value={selected} onChange={e=>setSelected(e.target.value)}>{runs.map(r=><option key={r.id} value={r.id}>{runLabel(r.status)} · {stampRun(r.start,getDisplayClock().timezone,getDisplayClock().clock_hours,getDisplayClock().clock_date)}</option>)}</select></label>}
  {error?<p role="alert">{error}</p>:loadingRuns?<p role="status">Loading runs…</p>:!selected&&jobId?<p>No runs recorded.</p>:!run?<p role="status">Loading log…</p>:<>
   <p>{runLabel(String(run.status))} · {stampRun(Number(run.end||run.start),getDisplayClock().timezone,getDisplayClock().clock_hours,getDisplayClock().clock_date)}</p>
   {progress?.mode==="analysis"&&<AnalysisResults id={selected}/>}
   <ConflictOutcomes logs={String(run.logs||"")}/>
   <details open={progress?.mode!=="analysis"}><summary>Raw run log</summary><pre>{String(run.logs||"No log entries")}</pre></details>
  </>}
 </div></Modal>
}

export function RunDetails({id,label,onOpen,onClose,autoOpen=false}:{id:string;label:string;onOpen?:()=>void;onClose?:()=>void;autoOpen?:boolean}) {
 const dialog=useRef<HTMLDialogElement>(null);
 const [run,setRun]=useState<Record<string,unknown>|null>(null);
 const [jobName,setJobName]=useState("Run details");
 const [error,setError]=useState("");
 const [logOpen,setLogOpen]=useState(false);
 async function open(){
  setRun(null);setError("");onOpen?.();dialog.current?.showModal();
  try{const r=await request<Record<string,unknown>>("runs/"+encodeURIComponent(id));setRun(r);const jobs=await request<Job[]>("jobs");setJobName(jobs.find(j=>j.id===r.job_id)?.name??"Deleted sync job")}catch(e){setError((e as Error).message)}
 }
 useEffect(()=>{if(autoOpen)void open()},[autoOpen]);
 let summary:Record<string,unknown>={};
 try{if(run?.summary)summary=typeof run.summary==="string"?JSON.parse(run.summary):run.summary as Record<string,unknown>}catch{/* unavailable summary */}
 const progress=summary.progress as Record<string,unknown>|undefined;
 return <>{!autoOpen&&<button className="link run-status-link" data-status={label} onClick={()=>void open()}>{label}</button>}
 {createPortal(<dialog aria-label={`Run details: ${jobName}`} className="dashboard-dialog" ref={dialog} onClose={onClose}>
 <header><h2>{jobName}</h2><button aria-label="Close" onClick={()=>dialog.current?.close()}><CloseIcon/></button></header>
 <div className="dashboard-dialog-body">{error?<p role="alert">{error}</p>:run?<>
 <p>{runLabel(String(run.status))} · {stampRun(Number(run.end||run.start),getDisplayClock().timezone,getDisplayClock().clock_hours,getDisplayClock().clock_date)} · {getDisplayClock().timezone}</p>
 {run.status==="error"&&<FailureHelp id={id}/>}
 <RunMetrics progress={progress} summary={summary} run={run}/>
 {Array.isArray(progress?.phase_events)&&<details><summary>Execution timeline</summary><ol>
 {(progress.phase_events as Array<{phase:string;at:number}>).map((event,i)=><li key={i}>{displayTime(new Date(event.at*1000))} · {event.phase}</li>)}</ol></details>}
 <button onClick={()=>setLogOpen(true)}><Icon path={actionIcons.log}/> View run log</button></>:<p>Loading…</p>}</div>
 </dialog>,document.body)}{logOpen&&<RunLogDialog runId={id} onClose={()=>setLogOpen(false)}/>}</>
}
export function RunMetrics({progress,summary={},run={},live=false}:{progress?:Record<string,unknown>;summary?:Record<string,unknown>;run?:Record<string,unknown>;live?:boolean}){
 const currents=Array.isArray(progress?.currents)&&progress.currents.length?progress.currents:progress?.current?[progress.current]:[];
 const percent=Number(progress?.files)?100*Number(progress?.completed||0)/Number(progress?.files):0;
 const dataPercent=Number(progress?.bytes_planned)?100*Number(progress?.bytes_done||0)/Number(progress?.bytes_planned):0;
 const analysis=progress?.mode==="analysis";
 if(!progress)return <><div className="box">Transferred or planned {String(summary.downloaded||0)} · Skipped {String(summary.skipped||0)} · Conflicts {String(summary.conflicts||0)} · Errors {String(summary.errors||0)}</div><p>Detailed measurements were unavailable for this run.</p></>;
 return <>
 <div className="box run-metrics">
 <div className="run-timing"><div><small>Started</small><b>{stampRun(Number(progress.start||run.start),getDisplayClock().timezone,getDisplayClock().clock_hours,getDisplayClock().clock_date)}</b></div>
 <div><small>Time zone</small><b>{getDisplayClock().timezone}</b></div><div><small>Elapsed time</small><b>{duration(progress.elapsed)}</b></div></div>
 {!(run.status==="error"&&!Number(progress.bytes_done))&&<>
 <div className="speed-stats"><div><small>Current speed · 5s</small><strong>{bytes(Number(progress.speed??0))}/s</strong></div>
 <div><small>{progress.transfer_seconds==null||(progress.transfer_seconds===0&&Number(progress.bytes_done)>0)?"Overall average speed":"Average transfer speed"}</small><strong>{bytes(Number(progress.transfer_seconds===0&&Number(progress.bytes_done)>0?progress.overall_speed:progress.average_speed??0))}/s</strong></div></div>
 {Array.isArray(progress.samples)&&<RunSpeedGraph samples={progress.samples}/>}
 </>}
 </div>
 <div className="box run-metrics"><h3>Full sync progress</h3><div className="progress-label"><span>Files processed</span><b>{String(progress.completed??0)} / {String(progress.files??0)}</b></div><TransferBar value={percent} moving={live&&!analysis} label="Files processed"/>
 <div className="progress-label"><span>Data transferred</span><b>{bytes(Number(progress.bytes_done??0))} / {progress.bytes_planned==null?"Calculating":bytes(Number(progress.bytes_planned))}</b></div><TransferBar value={dataPercent} moving={live&&!analysis} label="Data transferred"/>
 <small>📂 {String(progress.folders??0)} folders discovered · {String(progress.phase??"Scanning")}{progress.queue_position?" · Queue position "+String(progress.queue_position):""}</small>
 {progress.bandwidth_kib!=null&&<small>Bandwidth limit · {Number(progress.bandwidth_kib)?String(progress.bandwidth_kib)+" KiB/s":"Unlimited"}</small>}
 {!!progress.verification_total&&<><div className="progress-label"><span>Verification reads</span><b>{bytes(Number(progress.verification_bytes||0))} / {bytes(Number(progress.verification_total))}</b></div><TransferBar value={100*Number(progress.verification_bytes||0)/Number(progress.verification_total)} moving={live} label="Verification reads"/></>}
 <small>{bytes(progress.bytes_total==null?null:Number(progress.bytes_total))} discovered in source. Planned transfer size grows during scanning.{progress.unknown_sizes?" Some file sizes are unknown.":""}</small></div>
 {Array.isArray((progress.storage as {volumes?:unknown[]}|undefined)?.volumes)&&(progress.storage as {volumes:unknown[]}).volumes.length>0&&<div className="box destination-space-check"><h3>Destination space check</h3><StorageDetails storage={progress.storage}/></div>}
 {!!currents.length&&<div className="box"><h3>Active files · {currents.length}</h3>{currents.map((c,i)=>{
  const item=c as Record<string,unknown>,reading=item.status==="Verifying"||item.status==="Preparing",done=Number(reading?item.verify_done||0:item.done||0),total=reading?item.verify_total:item.size;
  return <div className="active-transfer" key={i}><p className="job-path">{String(item.path||"")}</p><small>{item.retry_at?"Retry "+String(item.retry_attempt)+" in "+Math.max(0,Math.ceil(Number(item.retry_at)-Date.now()/1000))+"s":item.status==="Verifying"?"Verifying":item.status==="Preparing"?"Preparing source":"Copying"}</small>
  {!!total&&<TransferBar value={100*done/Number(total)} moving={live} label={reading?"File verification":"File copy"}/>}<small>{bytes(done)} / {total==null?"Unknown":bytes(Number(total))}</small></div>
 })}</div>}
 <div className="box"><h3>Sync summary</h3><div className="sync-summary-grid">
 {summaryTiles(run,summary,progress).map(({label,value,kind,icon})=><div key={kind}><span className={"run-status "+kind}><Icon path={icon}/></span><span><small>{label}</small><b>{value==null?"—":String(value)}</b></span></div>)}
 </div></div>
 <div className="box"><h3>Scanned files and folders</h3><small>Latest 100 entries</small><ScannedItems items={progress?.items} cancelled={!live&&run.status==="cancelled"}/></div>
 </>;
}
function TransferBar({value,moving,label}:{value:number;moving:boolean;label:string}){
 const percent=Math.max(0,Math.min(100,Number.isFinite(value)?value:0));
 return <div className={"transfer-bar"+(moving?" moving":"")} role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(percent)}><span style={{width:percent+"%"}}/></div>;
}
function ProgressDetails({job,progress,autoOpen=false,onClose}:{job:Job;progress?:Record<string,unknown>;autoOpen?:boolean;onClose?:()=>void}) {
 const dialog=useRef<HTMLDialogElement>(null);
 const runId=useRef<unknown>(progress?.run_id);
 const [open,setOpen]=useState(false),[current,setCurrent]=useState(progress),[finished,setFinished]=useState<Record<string,unknown>|null>(null);
 const [logOpen,setLogOpen]=useState(false);
 useEffect(()=>{if(autoOpen){dialog.current?.showModal();setOpen(true)}},[autoOpen]);
 useEffect(()=>{
  if(!open||finished)return;
  let live=true,pending=false;
  async function poll(){
   if(pending)return;pending=true;
   try{
    const status=await request<Status>("status");
    if(!live)return;
    const p=status.progress?.[job.id];
    if(p&&(!runId.current||p.run_id===runId.current)){
     runId.current=p.run_id;setCurrent(p);
    }else if(runId.current){
     const result=await request<Record<string,unknown>>("runs/"+encodeURIComponent(String(runId.current)));
     if(live)setFinished(result);
    }
   }catch{/* History may be committed after the active status disappears. Retry. */}
   finally{pending=false}
  }
  void poll();const timer=setInterval(()=>void poll(),2000);
  return()=>{live=false;clearInterval(timer)};
 },[open,finished,job.id]);
 let summary:Record<string,unknown>={};
 try{if(finished?.summary)summary=typeof finished.summary==="string"?JSON.parse(finished.summary):finished.summary as Record<string,unknown>}catch{/* unavailable summary */}
 function show(){
  runId.current=progress?.run_id;setCurrent(progress);setFinished(null);dialog.current?.showModal();setOpen(true);
 }
 return <>{!autoOpen&&<Button size="sm" variant="outline" onClick={show}>Progress</Button>}
 {createPortal(<dialog aria-label={`Run progress: ${job.name}`} ref={dialog} className="dashboard-dialog live-progress-dialog" onClose={()=>{setOpen(false);onClose?.()}}>
 <header><h2>{job.name}</h2><button aria-label="Close" onClick={()=>dialog.current?.close()}><CloseIcon/></button></header>
 <div className="dashboard-dialog-body progress-content">
 {finished?<><p>{runLabel(String(finished.status))} · {stampRun(Number(finished.end||finished.start),getDisplayClock().timezone,getDisplayClock().clock_hours,getDisplayClock().clock_date)} · {getDisplayClock().timezone}</p>
 {finished.status==="error"&&runId.current&&<FailureHelp id={String(runId.current)}/>}
 <RunMetrics progress={summary.progress as Record<string,unknown>|undefined} summary={summary} run={finished}/>
 <button onClick={()=>setLogOpen(true)}><Icon path={actionIcons.log}/> View run log</button></>:
 current?<RunMetrics progress={current} live/>:<p>Waiting for sync progress…</p>}
 </div></dialog>,document.body)}{logOpen&&runId.current&&<RunLogDialog runId={String(runId.current)} onClose={()=>setLogOpen(false)}/>}</>
}


function HistoryButton({compact=false}:{compact?:boolean}){
 const dialog=useRef<HTMLDialogElement>(null);
 const [runs,setRuns]=useState<Run[]>([]),[error,setError]=useState("");
 const [jobs,setJobs]=useState<Job[]>([]);
 async function open(){setRuns([]);setJobs([]);setError("");dialog.current?.showModal();try{const [r,j]=await Promise.all([request<Run[]>("runs"),request<Job[]>("jobs")]);setRuns(r);setJobs(j)}catch(e){setError((e as Error).message)}}
 return <><button data-tour={!compact?"sync-history":undefined} className={compact?"compact-tool":"link history-link"} aria-label={compact?"History":undefined} title={compact?"History":undefined} onClick={()=>void open()}><Icon path="M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18M12 7v5l4 2"/><span className={compact?"tool-label":undefined}>History</span></button>
 <dialog aria-label="Run history" ref={dialog} className="dashboard-dialog"><header><h2>Run history · {getDisplayClock().timezone}</h2><button aria-label="Close" onClick={()=>dialog.current?.close()}><CloseIcon/></button></header>
 <div className="dashboard-dialog-body">{error&&<p role="alert">{error}</p>}{runs.map(r=><div key={r.id} className="line"><span className="tint" style={{color:"var(--"+({success:"mint",error:"red",interrupted:"blue",cancelled:"gold",analyzed:"purple"} as Record<string,string>)[r.status]+")"}}><Icon path={r.status==="success"?"M21 12a9 9 0 1 0-18 0 9 9 0 0 0 18 0M8 12l3 3 5-6":r.status==="cancelled"?"M21 12a9 9 0 1 0-18 0 9 9 0 0 0 18 0M12 6v6l4 2":r.status==="error"||r.status==="interrupted"?"M21 12a9 9 0 1 0-18 0 9 9 0 0 0 18 0M12 7v6m0 3v.1":"M2 12h5l3-8 4 16 3-8h5"}/></span><div className="grow">{jobs.find(j=>j.id===r.job_id)?.name??"Deleted sync job"}<small>{stampRun(r.start,getDisplayClock().timezone,getDisplayClock().clock_hours,getDisplayClock().clock_date)}</small></div><RunDetails id={r.id} label={runLabel(r.status)} onOpen={()=>dialog.current?.close()} onClose={()=>dialog.current?.showModal()}/></div>)}
 {!runs.length&&<p>No recent activity</p>}</div></dialog></>
}
function runLabel(status:string){return ({success:"Succeeded",error:"Failed",cancelled:"Cancelled",analyzed:"Analyzed",interrupted:"Interrupted",running:"In progress"} as Record<string,string>)[status]??status}
function JobDetails({job}:{job:Job}){
 return <button className="icon-action" aria-label="Details" title="Details" onClick={()=>location.assign("/ui/sync?job="+encodeURIComponent(job.id))}><Icon path={infoIcon}/></button>
}

const clockIcon="M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0M12 6v6l4 2";
const infoIcon="M12 11v6m0-10v1M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0";
const actionIcons:Record<string,string>={
 run:"M7 4l14 8-14 8z",analyze:"M4 19h16M6 15V9m6 6V4m6 11V7",
 cancel:"M6 6h12v12H6z",progress:infoIcon,toggle:"M4 6h16v14H4zM4 10h16M8 3v6m8-6v6",
 edit:"M4 20l4-1L20 7l-3-3L5 16z",duplicate:"M8 8h12v12H8zM4 16V4h12",
 reset:"M4 11a8 8 0 1 1 2 7M4 4v7h7",delete:"M4 7h16M9 7V4h6v3M7 7l1 13h8l1-13",details:infoIcon,
 log:"M6 3h9l4 4v14H6zM14 3v5h5M9 12h7M9 16h7"
};
const scheduleIcon=(enabled:boolean)=>enabled?"M4 6h16v14H4zM4 10h16M8 3v6m8-6v6M9 15h6":"M4 6h16v14H4zM4 10h16M8 3v6m8-6v6M9 15l2 2 4-4";
const folderIcon="M3 6h7l2 3h9v11H3z";
const sourceIcon="M6 18a5 5 0 0 1 0-10 7 7 0 0 1 13 2 4 4 0 0 1 0 8H6";
const protocolIcons:Record<string,string>={
 sftp:"M12 3l8 3v6c0 5-4 8-8 10-4-2-8-5-8-10V6zM9 12l2 2 4-5",
 ftp:"M3 7h18M3 17h18M6 4L3 7l3 3m12 4 3 3-3 3",
 ftps:"M4 7h11m-8-3L4 7l3 3m5 5h8v6h-8zM14 15v-3a2 2 0 0 1 4 0v3",
 webdav:"M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0zM3 12h18M12 3c5 5 5 13 0 18-5-5-5-13 0-18z",
 smb:"M3 4h18v13H3zM8 21h8m-4-4v4"
};
const modeIcon="M4 7h13l-3-3m3 3-3 3M20 17H7l3 3m-3-3 3-3";
const statusIcons:Record<string,[string,string]>={
 success:["mint","M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0M8 12l3 3 5-6"],
 error:["red","M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0M12 7v6m0 3v.1"],
 interrupted:["blue","M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0M12 7v6m0 3v.1"],
 cancelled:["gold",clockIcon],analyzed:["purple","M2 12h5l3-8 4 16 3-8h5"]
};
type Locations={directories:Directory[];mounts:Mount[];sources:Connection[]};
function jobLocation(job:Job,side:"source"|"dest",locations:Locations){
 const directory=locations.directories.find(d=>d.id===job[side+"_directory"]);
 const remote=locations.sources.find(s=>s.id===job[side+"_connection"]);
 const mount=locations.mounts.find(m=>m.id===job[side+"_mount"]);
 const relative=String(job[side+"_path"]||"").replace(/^\/+|\/+$/g,"");
 const root=mount?.path||String(job[side+"_mount"]||"");
 const path=remote?remote.protocol+"://"+String((remote as Connection & {host?:string;port?:number;path?:string}).host||remote.name)+((remote as Connection & {port?:number}).port?":"+ (remote as Connection & {port?:number}).port:"")+"/"+[String((remote as Connection & {path?:string}).path||"").replace(/^\/+|\/+$/g,""),relative].filter(Boolean).join("/"):root.replace(/[\\/]+$/,"")+(relative?"/"+relative:"")||"/";
 return {name:directory?.name||remote?.name||String(job[side+"_mount"]||"Folder"),path,relative:String(job[side+"_path"]||"/"),provider:job[side+"_connection"]?(remote?.protocol||"Remote").toUpperCase():"Local",remote:!!job[side+"_connection"],icon:remote?protocolIcons[remote.protocol]||sourceIcon:folderIcon};
}
type JobAction=(j:Job,k:string)=>Promise<boolean>;
function JobFolder({job,side,locations}:{job:Job;side:"source"|"dest";locations:Locations}){
 const source=side==="source", two=job.sync_mode==="two_way";
 const restricted=!!job[side+"_restricted"];
 const {path,relative,name,provider,icon}=restricted?{path:"Restricted directory",relative:"Access restricted",name:"Restricted directory",provider:"Restricted",icon:folderIcon}:jobLocation(job,side,locations);
 return <div className="job-folder" title={path}><span className="job-folder-icon"><Icon path={icon}/></span><div><small>{two?(source?"Left":"Right"):(source?"Source":"Destination")} · {provider}</small><b>{name}</b><span className="job-folder-path">{relative}</span></div></div>;
}
export function JobActionGroup({job,active,action,progress,onEdit,onDetails}:{job:Job;active:boolean;action:JobAction;progress?:Record<string,unknown>;onEdit:()=>void;onDetails:()=>void}){
 const restricted=!!(job.source_restricted||job.dest_restricted);
 const sync=active?[["Progress","progress"],["Cancel run","cancel"],["Run log","log"]]:[["Sync now","run"],["Analyze","analyze"],["Run log","log"],...((job.cron||job.interval)?[[job.enabled?"Pause schedule":"Enable schedule","toggle"]]:[])];
 const manage=active?[["Details","details"]]:[["Edit","edit"],["Duplicate","duplicate"],["Reset state","reset"],["Delete","delete"],["Details","details"]];
 const [showProgress,setShowProgress]=useState(false);
 const [showLog,setShowLog]=useState(false);
 return <>{[[ "Sync",sync],["Manage",manage]].map(([label,items])=><div className="action-group" key={label as string}><small>{label as string}</small><div>{(items as string[][]).map(([text,key])=><button key={key} disabled={restricted&&["edit","duplicate","toggle"].includes(key)} className={"icon-action"+(key==="delete"?" bad":"")} data-action={key} aria-label={text} title={restricted&&["edit","duplicate","toggle"].includes(key)?"Directory access restricted":text} onClick={()=>{
  if(key==="edit")onEdit();else if(key==="details")onDetails();else if(key==="progress")setShowProgress(true);else if(key==="log")setShowLog(true);else void action(job,key);
 }}><Icon path={key==="toggle"?scheduleIcon(!!job.enabled):actionIcons[key]}/></button>)}</div></div>)}
 {showProgress&&<ProgressDetails job={job} progress={progress} autoOpen onClose={()=>setShowProgress(false)}/>}
 {showLog&&<RunLogDialog jobId={job.id} onClose={()=>setShowLog(false)}/>}</>
}
function JobDetailDialog({job,locations,active,progress,action,onClose,onEdit}:{job:Job;locations:Locations;active:boolean;progress?:Record<string,unknown>;action:JobAction;onClose:()=>void;onEdit:()=>void}){
 const dialog=useRef<HTMLDialogElement>(null);
 const [runs,setRuns]=useState<Run[]>([]),[failed,setFailed]=useState<Array<{path:string;reason:string}>|null>(null),[error,setError]=useState("");
 useEffect(()=>{const d=dialog.current;d?.showModal();return()=>d?.close()},[]);
 useEffect(()=>{void request<Run[]>("runs?job_id="+encodeURIComponent(job.id)).then(setRuns).catch(e=>setError(e.message))},[job.id]);
 async function failedFiles(){try{setFailed(await request("jobs/"+job.id+"/failed-files"))}catch(e){setError((e as Error).message)}}
 async function retry(path:string){try{await request("jobs/"+job.id+"/retry-file","POST",{path});setFailed(null);notify("File retry requested.")}catch(e){setError((e as Error).message)}}
 const mode=job.sync_mode==="two_way"?"Two-way":job.delete_extras?"Mirror":"One-way";
 const actions=active?[["Progress","progress"],["Cancel run","cancel"]]:[["Sync now","run"],["Analyze","analyze"],...(!(job.source_restricted||job.dest_restricted)?[["Edit","edit"],...((job.cron||job.interval)?[[job.enabled?"Pause schedule":"Enable schedule","toggle"]]:[]),["Duplicate","duplicate"]]:[]),["Reset state","reset"],["Delete","delete"]];
 const [progressOpen,setProgressOpen]=useState(false);
 const [logOpen,setLogOpen]=useState(false);
 const restrictedLocation={name:"Restricted directory",path:"Access restricted",remote:false,icon:folderIcon};
 const source=job.source_restricted?restrictedLocation:jobLocation(job,"source",locations),dest=job.dest_restricted?restrictedLocation:jobLocation(job,"dest",locations);
 return createPortal(<dialog aria-label={`Sync job details: ${job.name}`} ref={dialog} className="dashboard-dialog job-detail-dialog" onCancel={onClose}><header><h2>{job.name}</h2><button aria-label="Close" onClick={onClose}><CloseIcon/></button></header>
 <div className="dashboard-dialog-body"><div className="job-detail-info">
 {[[ "Mode",mode,job.sync_mode==="two_way"?"Shares changes between folders":job.delete_extras?"Removes destination-only files":"Keeps destination-only files","purple"],
 ["Schedule",schedule(job),getDisplayClock().timezone+((job.cron||job.interval)&&!job.enabled?" · Paused":""),"blue"],
 [job.sync_mode==="two_way"?"Right folder":"Destination",dest.name,dest.path,"gold"],
 [job.sync_mode==="two_way"?"Left folder":"Source",source.name,source.path,source.remote?"mint":"blue"]].map(([label,value,desc,color],i)=><div key={label} className="detail-info-card"><span className="detail-icon" style={{"--detail-color":"var(--"+color+")"} as React.CSSProperties}><Icon path={[modeIcon,clockIcon,dest.icon,source.icon][i]}/></span><div><small>{label}</small><b>{value}</b><small>{desc}</small></div></div>)}
 </div><h2>Actions</h2><div className="detail-actions">{actions.map(([label,key])=><button key={key} data-action={key} className={key==="delete"?"bad":""} onClick={()=>{if(key==="edit")onEdit();else if(key==="progress")setProgressOpen(true);else void action(job,key).then(ok=>{if(ok)onClose()})}}><Icon color={key==="edit"?"var(--cink-accent)":undefined} path={key==="toggle"?(job.enabled?"M4 6h16v14H4zM4 10h16M8 3v6m8-6v6M9 15h6": "M4 6h16v14H4zM4 10h16M8 3v6m8-6v6M9 15l2 2 4-4"):actionIcons[key]}/>{label}</button>)}
 <button onClick={()=>void failedFiles()}><Icon path={statusIcons.error[1]}/>Failed files</button>
 {job.can_manage_access===true&&<button type="button" data-job-access={job.id}><Icon path="M12 22s8-4 8-11V5l-8-3-8 3v6c0 7 8 11 8 11z"/>Access controls</button>}
 <button data-action="log" onClick={()=>setLogOpen(true)}><Icon path={actionIcons.log}/>Run log</button></div>
 {logOpen&&<RunLogDialog jobId={job.id} onClose={()=>setLogOpen(false)}/>}
 {progressOpen&&<ProgressDetails job={job} progress={progress} autoOpen onClose={()=>setProgressOpen(false)}/>}
 {failed&&<Modal title="Failed files" onClose={()=>setFailed(null)}><div className="notice-list">{failed.length?failed.map(f=><article key={f.path} className="notice-entry error"><b>{f.path}</b><small>{f.reason}</small><button onClick={()=>void retry(f.path)}>Retry file</button></article>):<p>No failed files recorded.</p>}</div></Modal>}
 <DependencyControl jobId={job.id}/><JobNoticeControl jobId={job.id}/>{!(job.source_restricted||job.dest_restricted)&&<JobRevisions jobId={job.id}/>}
 {!!job.watch_enabled&&<MonitorHealth jobId={job.id}/>}
 {error&&<p role="alert">{error}</p>}<h2>Recent runs</h2>{runs.map(r=><div key={r.id} className="line recent-run-row"><span className="run-row-icon" style={{"--status-color":"var(--"+(statusIcons[r.status]?.[0]||"soft")+")"} as React.CSSProperties}><Icon path={statusIcons[r.status]?.[1]||statusIcons.analyzed[1]}/></span><div className="grow">{job.name}<small>{stampRun(r.start,getDisplayClock().timezone,getDisplayClock().clock_hours,getDisplayClock().clock_date)}</small></div><RunDetails id={r.id} label={runLabel(r.status)}/></div>)}{!runs.length&&<p>No recent activity.</p>}
 </div></dialog>,document.body);
}

function scheduleLabel(j:Job){
 return schedule(j)+((j.cron||j.interval)&&!j.enabled?" · Paused":"");
}




export function stampRun(value:number|string,zone:string,hours:string,date:string){
 const n=Number(value);
 return Number.isFinite(n)&&n>0?formatDate(new Date(n*1000),zone,hours,date):"Unavailable";
}



function duration(value:unknown){
 if(value==null||!Number.isFinite(Number(value)))return "Unavailable";
 const n=Math.max(0,Math.floor(Number(value)));
 return [Math.floor(n/3600),Math.floor(n/60)%60,n%60].map(v=>String(v).padStart(2,"0")).join(":");
}
function StorageDetails({storage}:{storage:unknown}){
 const data=storage as {volumes?:Array<Record<string,unknown>>}|null;
 if(!Array.isArray(data?.volumes)||!data.volumes.length)return <p>Destination space measurements unavailable.</p>;
 return <>{data.volumes.map((v,i)=>{
  const path=String(v.path??"Destination");
  const state=v.sufficient===false?"warning":v.sufficient==null?"unknown":"ok";
  const metrics=[["Estimated writes",v.required_bytes],["Free space",v.available_bytes],["Reserved space",v.reserve_bytes]] as const;
  return <section key={i} className="react-storage-volume">
   <header><span className="feature-symbol"><FeatureIcon name="storage"/></span><b title={path}>{path}</b></header>
   <div className="storage-metrics">{metrics.map(([label,value])=><div key={label}><small>{label}</small><strong>{bytes(value==null?null:Number(value))}</strong></div>)}</div>
   <p className="storage-status" data-state={state}><FeatureIcon name={state==="ok"?"check":"alert"}/>{state==="warning"?"Insufficient space":state==="unknown"?"Some sizes unknown. Checked during transfer.":"Space available at preflight."}</p>
  </section>
 })}</>
}
function ScannedItems({items,cancelled=false}:{items:unknown;cancelled?:boolean}){
 if(!Array.isArray(items))return <p>Detailed measurements unavailable.</p>;
 const groups=[["Scanned files and folders",false],["Skipped files and folders",true]] as const;
 return <>{groups.map(([label,skipped])=>{
  const entries=groupScanEntries(finalScanEntries(items as Array<Record<string,unknown>>,cancelled),skipped);
  return <details key={label} open={!skipped}><summary>{label} · {entries.length}</summary>
  <div className="run-items">{entries.length?entries.map((v,i)=><div key={i} className="run-item"><span className={"run-status "+(v.directory?"entry-folder":"entry-file")}><Icon path={v.directory?"M3 6h7l2 3h9v11H3z":"M6 3h8l4 4v14H6zM14 3v5h4"}/></span>
  <div><span className="job-path">{String(v.path??"Unknown path")}</span><small>{v.directory?"Folder":"File"} · {bytes(v.size==null?null:Number(v.size))} · <span className={entryStatus(v.status).className}>{String(v.status??"Scanned")}</span></small></div></div>):<small>No entries in this group yet.</small>}</div></details>
 })}</>
}



function summaryTiles(run:Record<string,unknown>,summary:Record<string,unknown>,progress:Record<string,unknown>|undefined){
 const p=progress??{},planned=p.planned_files;
 const success="M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0M8 12l3 3 5-6";
 const arrow="M5 12h14m-6-6 6 6-6 6";
 const skipped="M4 5l12 7-12 7zM19 5v14";
 const error="M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0M12 7v6m0 3v.1";
 const pending=planned==null?null:Math.max(0,Number(planned)-(Number(p.transferred_files)||0)-(Number(p.failed_files)||0)-(Number(p.analyzed_files)||0)-(Number(p.rechecked_skips)||0));
 const analyzing=p.mode==="analysis"||run.status==="analyzed";
 return [
  ...(analyzing?[{label:"Planned",value:planned??summary.downloaded,kind:"transferring",icon:arrow}]:[
   {label:"Transferred",value:p.transferred_files??summary.downloaded,kind:"transferred",icon:success},
   {label:"Awaiting transfer",value:pending,kind:"transferring",icon:arrow}]),
  {label:"Skipped",value:p.skipped_files??summary.skipped,kind:"skipped",icon:skipped},
  {label:"Errors",value:p.failed_files??summary.errors,kind:"failed",icon:error}
 ];
}


function RunSpeedGraph({samples}:{samples:unknown[]}){
 const rates=samples.map((_,i)=>samples.slice(Math.max(0,i-4),i+1).reduce<number>((sum,v)=>sum+(Number(v)||0),0)/5);
 const max=Math.max(1,...rates);
 const points=rates.map((v,i)=>[i*100/Math.max(1,rates.length-1),92-v/max*80]);
 const path=smoothPath(points);
 const [tip,setTip]=useState<{index:number;x:number;y:number}|null>(null);
 const index=useRef(rates.length-1);
 function show(i:number,rect:DOMRect){
  if(!rates.length)return;
  const n=Math.max(0,Math.min(rates.length-1,i));index.current=n;
  setTip({index:n,x:Math.max(8,Math.min(innerWidth-235,rect.left+(n+.5)*rect.width/rates.length+14)),y:Math.max(8,Math.min(innerHeight-80,rect.top+rect.height/2+14))});
 }
 return <div className="run-graph"><svg viewBox="0 0 100 100" preserveAspectRatio="none" style={{width:"100%",height:120,display:"block"}} role="img" tabIndex={0}
 aria-label="Transfer speed over the last 60 seconds. Use arrow keys to inspect values."
 onPointerMove={e=>{const r=e.currentTarget.getBoundingClientRect();show(Math.floor((e.clientX-r.left)/r.width*rates.length),r)}}
 onPointerLeave={()=>setTip(null)} onFocus={e=>show(rates.length-1,e.currentTarget.getBoundingClientRect())} onBlur={()=>setTip(null)}
 onKeyDown={e=>{if(e.key==="Escape"){setTip(null);return}if(e.key==="ArrowLeft"||e.key==="ArrowRight"){e.preventDefault();show(index.current+(e.key==="ArrowLeft"?-1:1),e.currentTarget.getBoundingClientRect())}}}>
 <path d="M0 12H100 M0 52H100 M0 92H100" stroke="var(--edge)" strokeWidth=".6" vectorEffect="non-scaling-stroke" fill="none"/>
 {path&&<><path d={path+" L100 92 L0 92 Z"} fill="var(--mint)" opacity=".15"/><path d={path} stroke="var(--mint)" strokeWidth="2" vectorEffect="non-scaling-stroke" fill="none"/></>}
 </svg>
 {tip&&<div className="run-speed-tooltip" role="tooltip" style={{left:tip.x,top:tip.y}}>{rates.length-1-tip.index===0?"Latest":(rates.length-1-tip.index)+"s ago"}<br/>Transfer speed · {bytes(rates[tip.index])}/s</div>}
 <div className="row run-graph-footer"><small>60 seconds ago</small><small>Peak {bytes(max===1?0:max)}/s</small><small>Now</small></div></div>
}


