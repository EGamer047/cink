import {Pagination} from "../Pagination";
import {displayTimestamp} from "../dateFormat";
import { useEffect, useRef, useState } from "react";
import { apiRequest, ApiError } from "../api";
import { Modal } from "../Modal";
import {FeatureIcon} from "../FeatureIcon";
import "./activity-center.css";
import {ActivityCenter} from "./ActivityCenter";
import "./browser-tools.css";

function ToolButton({icon,label,onClick}:{icon:string;label:string;onClick:()=>void}){
 return <button type="button" data-shortcut={label==="Recovery browser"?"recovery":"conflicts"} className="compact-tool" aria-label={label} title={label} onClick={onClick}><FeatureIcon name={icon}/><span className="tool-label">{label}</span></button>
}

type SearchResult = {kind:"job"|"directory"|"source"|"run";id:string;title:string;status?:string;job_id?:string};
const searchKinds={job:["details","Sync job"],directory:["folder","Directory"],source:["storage","Sync source"],run:["clock","Run"]} as const;
export type JobHealth = {id:string;name:string;state:string;consecutive_failures:number;last_status:string|null;last_success:number|null;last_run_id:string|null;next_run:number|null};

export function FailureHelp({id}:{id:string}){
 const [help,setHelp]=useState<{message:string;reason:string}|null>(null);
 useEffect(()=>{let live=true;setHelp(null);void apiRequest<{message:string;reason:string}>("runs/"+encodeURIComponent(id)+"/failure-help")
  .then(r=>{if(live)setHelp(r)}).catch(()=>{});return()=>{live=false}},[id]);
 return help?<div className="failure-help" role="alert"><FeatureIcon name="alert"/><div><b>Run failed</b><p>{help.reason}</p><p><strong>Suggested checks</strong> · {help.message}</p></div></div>:null;
}
export function MonitorHealth({jobId}:{jobId:string}){
 const [info,setInfo]=useState<{mode:string;pending:boolean;error:boolean;last_scan_age:number}|null>(null);
 useEffect(()=>{let live=true;const load=()=>void apiRequest<Array<{job_id:string;mode:string;pending:boolean;error:boolean;last_scan_age:number}>>("operations/monitoring")
  .then(r=>{if(live)setInfo(r.find(x=>x.job_id===jobId)||null)}).catch(()=>{});
  load();const timer=setInterval(load,10000);return()=>{live=false;clearInterval(timer)};
 },[jobId]);
 const status=info?(info.error?"Needs attention":info.mode==="events"?"Filesystem events":"Polling"):"Waiting for baseline";
 return <div className="detail-info-card monitor-health" style={{"--detail-color":info?.error?"var(--red)":"var(--blue)"} as React.CSSProperties}>
  <span className="detail-icon"><FeatureIcon name="activity"/></span>
  <div><b>Folder monitoring</b><small>{status}{info?.pending&&" · Changes pending"}</small>
   {info&&<small>Last reconciliation · {Math.round(info.last_scan_age)}s ago</small>}</div>
 </div>;
}

export function resultUrl(item:SearchResult) {
 const id=encodeURIComponent(item.id);
 if(item.kind==="job")return "/ui/sync?job="+id;
 if(item.kind==="run")return "/ui/sync?run="+id;
 return "/ui/"+(item.kind==="directory"?"directories":"sources")+"?select="+id;
}
export function GlobalSearch({enabledPages,hideTrigger=false}:{enabledPages:string[];hideTrigger?:boolean}) {
 const [open,setOpen]=useState(false),[query,setQuery]=useState(""),[results,setResults]=useState<SearchResult[]>([]);
 const [loading,setLoading]=useState(false),[error,setError]=useState("");
 const input=useRef<HTMLInputElement>(null);
 const [collapsed,setCollapsed]=useState<Set<SearchResult["kind"]>>(new Set());
 useEffect(()=>{
  const handler=()=>setOpen(true);
  window.addEventListener("cink-open-search",handler);return()=>window.removeEventListener("cink-open-search",handler);
 },[]);
 useEffect(()=>{if(open)input.current?.focus()},[open]);
 useEffect(()=>{
  let live=true;
  setResults([]);setError("");setLoading(false);setCollapsed(new Set());
  if(!open||query.trim().length<2)return;
  setLoading(true);
  const timer=setTimeout(()=>{void apiRequest<SearchResult[]>("operations/search?q="+encodeURIComponent(query.trim()))
   .then(r=>{if(live)setResults(r)}).catch(e=>{if(live)setError(e.message)}).finally(()=>{if(live)setLoading(false)})},250);
  return()=>{live=false;clearTimeout(timer)};
 },[query,open]);
 const visible=results.filter(r=>enabledPages.includes(r.kind==="job"||r.kind==="run"?"sync":r.kind==="directory"?"directories":"sources"));
 function close(){setOpen(false);setQuery("")}
 function toggleGroup(kind:SearchResult["kind"]){setCollapsed(previous=>{const next=new Set(previous);if(next.has(kind))next.delete(kind);else next.add(kind);return next})}
 return <>{!hideTrigger&&<button type="button" aria-label="Global search" title="Search (Ctrl+K)" onClick={()=>setOpen(true)}>
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" aria-hidden="true"><circle cx="10" cy="10" r="7"/><path d="m15 15 6 6"/></svg></button>}
 {open&&<Modal title="Search workspace" wide onClose={close}><div className="operations-tools workspace-search">
  <label>Search jobs, directories, sources and runs<input ref={input} type="search" value={query} onChange={e=>setQuery(e.target.value)} placeholder="Enter at least two characters"/></label>
  {loading?<p role="status">Searching…</p>:error?<p role="alert">{error}</p>:query.trim().length<2?<p>Enter a name or run status.</p>:!visible.length?<p>No results found.</p>:
   <div className="search-groups">{(["job","directory","source","run"] as const).map(kind=>{
    const items=visible.filter(r=>r.kind===kind);if(!items.length)return null;
    const expanded=!collapsed.has(kind);
    return <section className="search-group" data-kind={kind} key={kind}>
     <button type="button" className="search-group-heading" aria-expanded={expanded} aria-controls={"search-group-"+kind} onClick={()=>toggleGroup(kind)}>
      <span className="feature-symbol"><FeatureIcon name={searchKinds[kind][0]}/></span>
      <b>{{job:"Sync jobs",directory:"Directories",source:"Sync sources",run:"Runs"}[kind]}</b>
      <span className="search-group-count">{items.length}</span><span className="search-group-chevron" aria-hidden="true">{expanded?"⌃":"⌄"}</span>
     </button>
     <ul id={"search-group-"+kind} className="workspace-search-results" hidden={!expanded}>{items.map(r=><li key={r.kind+r.id}><a href={resultUrl(r)}>
      <span><b>{r.title}</b>{r.status&&<small>{r.status}</small>}</span>
     </a></li>)}</ul>
    </section>
   })}</div>}
 </div></Modal>}</>;
}

export function OperationsCenter() {
 return <ActivityCenter/>;
}

type RecoveryRun = {id:string;name:string;start:number};
type RecoveryItem = {name:string;is_directory:boolean;size:number};
export function RecoveryBrowser() {
 const [success,setSuccess]=useState("");
 const [loading,setLoading]=useState(false);
 const [open,setOpen]=useState(false),[runs,setRuns]=useState<RecoveryRun[]>([]),[run,setRun]=useState("");
 const [path,setPath]=useState(""),[items,setItems]=useState<RecoveryItem[]>([]),[error,setError]=useState("");
 const [confirm,setConfirm]=useState(""),[version,setVersion]=useState(0),[busy,setBusy]=useState(false);
 const [collision,setCollision]=useState(false);
 useEffect(()=>{if(!open)return;let live=true;setError("");setLoading(true);
  const query=run?"?"+new URLSearchParams({run_id:run,path}):"";
  void apiRequest<{runs?:RecoveryRun[];items?:RecoveryItem[]}>("operations/recovery"+query)
   .then(r=>{if(live){setRuns(r.runs||[]);setItems(r.items||[])}}).catch(e=>{if(live)setError(e.message)}).finally(()=>{if(live)setLoading(false)});
  return()=>{live=false};
 },[open,run,path,version]);
 function close(){setOpen(false);setRun("");setPath("");setConfirm("");setError("");setCollision(false);setSuccess("")}
 async function restore(){setBusy(true);setError("");try{
  await apiRequest("operations/recovery/restore","POST",{run_id:run,path:confirm,confirm:true});
  setSuccess("File restored to its original location.");notify("File restored to its original location.");setConfirm("");setRun("");setPath("");setVersion(v=>v+1);
 }catch(e){setError((e as Error).message);if(e instanceof ApiError&&e.message.includes("original path already exists"))setCollision(true)}finally{setBusy(false)}}
 return <><ToolButton icon="restore" label="Recovery browser" onClick={()=>setOpen(true)}/>{open&&<Modal title="Recovery browser" onClose={close}>
  <div className="operations-tools">{error&&<p role="alert">{error}</p>}
  {success&&<p role="status" className="info-note">{success}</p>}
  {confirm?<><p>Move <b>{confirm}</b> back to its original path? Existing files will not be overwritten.</p>
   <footer><button onClick={()=>{setConfirm("");setCollision(false);setError("")}}>Cancel</button><button className="primary" disabled={busy||collision} onClick={()=>void restore()}>Restore</button></footer></>:
  run?<><header className="tool-browser-header"><button onClick={()=>{if(path)setPath(path.split("/").slice(0,-1).join("/"));else setRun("")}}>← Back</button><span className="tool-breadcrumb"><FeatureIcon name="folder"/> Trash / {path||"Root"}</span></header>
   {loading?<p role="status">Loading folder…</p>:error?null:!items.length?<p>This folder is empty.</p>:<ul className="tool-list recovery-list">{items.map(i=>{const p=path?path+"/"+i.name:i.name;return <li key={i.name}>
    {i.is_directory?<button onClick={()=>setPath(p)}><span className="feature-symbol"><FeatureIcon name="folder"/></span><span className="tool-file-name">{i.name}</span><span className="recovery-open">Open ›</span></button>:<div className="tool-item"><span className="feature-symbol"><FeatureIcon name="file"/></span><span className="tool-file-name">{i.name}</span><button onClick={()=>setConfirm(p)}>Restore</button></div>}
   </li>})}</ul>}</>:
  <><p className="info-note">Browse files moved into Cink Stor Trash by recent local Mirror runs.</p>
   {loading?<p role="status">Loading recoverable runs…</p>:error?null:!runs.length?<p>No recoverable runs found.</p>:<ul className="tool-list recovery-list">{runs.map(r=><li key={r.id}><button onClick={()=>{setRun(r.id);setPath("")}}><span className="feature-symbol" data-kind="backup"><FeatureIcon name="folder"/></span><span className="tool-file-name"><b>{r.name}</b><small>{displayTimestamp(new Date(r.start*1000))}</small></span><span className="recovery-open">Open ›</span></button></li>)}</ul>}</>}
  </div></Modal>}</>;
}

export function AnalysisResults({id}:{id:string}) {
 const [size,setSize]=useState(50),[kind,setKind]=useState(""),[offset,setOffset]=useState(0),[error,setError]=useState("");
 const [data,setData]=useState<{items:Array<{kind:string;detail:string;reason?:string}>;total:number;omitted?:number;guard?:string|null}|null>(null);
 useEffect(()=>{let live=true;setData(null);setError("");
  void apiRequest<typeof data>("runs/"+encodeURIComponent(id)+"/analysis?limit="+size+"&offset="+offset+(kind?"&kind="+kind:""))
   .then(r=>{if(live)setData(r)}).catch(e=>{if(live)setError(e.message)});return()=>{live=false};
 },[id,kind,offset,size]);
 return <section className="operations-tools"><h3>Analysis actions</h3>
  <label>Action type<select value={kind} onChange={e=>{setKind(e.target.value);setOffset(0)}}><option value="">All retained actions</option>
   {["folder","create","update","remove","copy","conflict","skip","notice"].map(k=><option key={k} value={k}>{k}</option>)}</select></label>
  {error?<p role="alert">{error}</p>:!data?<p>Loading…</p>:<>
   {data.guard&&<aside className="analysis-guard" role="status"><FeatureIcon name="alert"/><div><b>Mirror removal blocked</b><p>{data.guard}</p><small className="info-note">Any removal listed below was a proposal. No files were removed.</small></div></aside>}
   <small>{data.total} retained entries. Run logs may be truncated.</small>
   {!!data.omitted&&<small>{data.omitted} additional decisions omitted.</small>}
   <div className="revision-changes">{data.items.map((r,i)=><article className="analysis-entry" data-kind={r.kind} key={offset+i}>
    <b>{r.kind==="remove"&&data.guard?"Blocked removal":({folder:"Create directory",create:"Create file",update:"Update file",remove:"Would remove",copy:"Copy",conflict:"Conflict",skip:"Skip",notice:"Notice"} as Record<string,string>)[r.kind]||r.kind}</b>
    <span>{r.detail}</span>{r.reason&&<small>{r.reason}</small>}
   </article>)}</div>
   <Pagination size={size} page={Math.floor(offset/size)} total={data.total} onSize={n=>{setSize(n);setOffset(0)}} onPage={n=>setOffset(n*size)}/></>}
 </section>;
}

export function ConflictBrowser(){
 const [success,setSuccess]=useState("");
 const [loading,setLoading]=useState(false),[scanned,setScanned]=useState(false);
 const [open,setOpen]=useState(false),[jobs,setJobs]=useState<Array<{id:string;name:string;dest_mount?:string;dest_connection?:string|null;sync_mode?:string;source_mount?:string;source_connection?:string|null}>>([]);
 const [job,setJob]=useState(""),[items,setItems]=useState<Array<{path:string;original:string;side?:"a"|"b"}>>([]);
 const [truncated,setTruncated]=useState(false),[confirm,setConfirm]=useState<{path:string;original:string;side?:"a"|"b"}|null>(null),[error,setError]=useState(""),[busy,setBusy]=useState(false);
 useEffect(()=>{if(!open)return;let live=true;setLoading(true);void apiRequest<typeof jobs>("jobs").then(j=>{if(live)setJobs(j.filter(x=>x.dest_mount||x.dest_connection||x.sync_mode==="two_way"&&(x.source_mount||x.source_connection)))})
  .catch(e=>{if(live)setError(e.message)}).finally(()=>{if(live)setLoading(false)});return()=>{live=false}},[open]);
 async function scan(){if(!job)return;setBusy(true);setError("");setItems([]);setScanned(false);try{
  const r=await apiRequest<{items:typeof items;truncated:boolean}>("operations/conflicts?job_id="+encodeURIComponent(job));
  setItems(r.items);setTruncated(r.truncated);setScanned(true);
 }catch(e){setError((e as Error).message)}finally{setBusy(false)}}
 async function restore(){setBusy(true);setError("");try{
  if(!confirm)return;
  const result=await apiRequest<{previous_version?:string|null}>("operations/conflicts/restore","POST",{job_id:job,path:confirm.path,side:confirm.side||"b",confirm:true});
  const message=result.previous_version?"Version restored. Previous version saved as "+result.previous_version:"Version restored.";
  setSuccess(message);notify(message);
  setConfirm(null);await scan();
 }catch(e){setError((e as Error).message)}finally{setBusy(false)}}
 function close(){setOpen(false);setJob("");setItems([]);setConfirm(null);setError("");setTruncated(false);setScanned(false);setSuccess("")}
 return <><ToolButton icon="conflict" label="Conflict browser" onClick={()=>setOpen(true)}/>{open&&<Modal title="Conflict browser" onClose={close}>
 <div className="operations-tools">{error&&<p role="alert">{error}</p>}
 {success&&<p role="status" className="info-note">{success}</p>}
 {confirm?<><p>Restore the preserved version of <b>{confirm.original}</b>? The current file will be retained as a previous version.</p><small>{confirm.side&&"Location "+confirm.side.toUpperCase()+" · "}Preserved file · {confirm.path}</small>
 <footer><button onClick={()=>setConfirm(null)}>Cancel</button><button className="primary" disabled={busy} onClick={()=>void restore()}>Restore version</button></footer></>:
 <><label>Sync job<select value={job} onChange={e=>{setJob(e.target.value);setItems([]);setTruncated(false);setScanned(false)}}>
 <option value="">Choose job</option>{jobs.map(j=><option key={j.id} value={j.id}>{j.name}</option>)}</select></label>
 {loading?<p role="status">Loading jobs…</p>:!jobs.length?<p>No sync jobs available.</p>:null}
 <button className="tool-browser-button" disabled={!job||busy} onClick={()=>void scan()}>{busy?"Scanning…":"Scan for conflict copies"}</button>
 {truncated&&<p>Scan limit reached. Results may be incomplete.</p>}
 {scanned&&!items.length&&<p role="status">No conflict copies found.</p>}
 <ul className="tool-list conflict-list">{items.map(i=><li key={(i.side||"b")+":"+i.path}><div className="tool-item"><span className="feature-symbol"><FeatureIcon name="file"/></span><div className="tool-file-name"><b>{i.original.split("/").pop()}</b>{i.side&&<small>Location {i.side.toUpperCase()}</small>}<small>Original · {i.original}</small><small>Preserved · {i.path}</small></div><button onClick={()=>setConfirm(i)}>Review restore</button></div></li>)}</ul></>}
 </div></Modal>}</>
}
import {notify} from "../notifications";
