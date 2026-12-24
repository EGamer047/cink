import {Pagination} from "../Pagination";
import {displayTimestamp} from "../dateFormat";
import {useEffect,useState} from "react";
import {apiRequest} from "../api";
import {Modal} from "../Modal";
import {FeatureIcon} from "../FeatureIcon";
import type {JobHealth} from "./OperationsTools";

type Run={id:string;job_id:string;name:string|null;status:string;start:number};
type Activity={items:Run[];total:number;active:string[];progress:Record<string,Record<string,unknown>>};
type SummaryItem={id:string;name:string;detail:string};

const statusNames:Record<string,string>={success:"Success",error:"Failed",analyzed:"Analyzed",cancelled:"Cancelled",interrupted:"Interrupted"};
function dateLabel(seconds:number){
 const d=new Date(seconds*1000);
 return Number.isFinite(d.getTime())?displayTimestamp(d):"Unknown";
}
function Summary({icon,title,empty,items}:{icon:string;title:string;empty:string;items:SummaryItem[]}){
 const heading=<><span className="feature-symbol" data-kind={icon}><FeatureIcon name={icon}/></span><b>{title}</b><span className="activity-count">{items.length}</span></>;
 return items.length?<details className="activity-summary">
  <summary>{heading}<span className="activity-expand" aria-hidden="true">⌄</span></summary>
  <ul>{items.map(item=><li key={item.id}><div><b>{item.name}</b><small>{item.detail}</small></div><a className="tool-action" href={"/ui/sync?job="+encodeURIComponent(item.id)}>View job</a></li>)}</ul>
 </details>:<section className="activity-summary activity-summary-empty"><div className="activity-summary-heading">{heading}</div><small>{empty}</small></section>;
}
export function ActivityCenter(){
 const [pageSize,setPageSize]=useState(20);
 const [open,setOpen]=useState(false),[filter,setFilter]=useState(""),[offset,setOffset]=useState(0);
 const [data,setData]=useState<Activity|null>(null),[health,setHealth]=useState<JobHealth[]>([]),[error,setError]=useState("");
 useEffect(()=>{
  if(!open)return;
  let live=true,inFlight=false;
  const load=()=>{if(inFlight)return;inFlight=true;void Promise.all([
   apiRequest<Activity>("operations/activity?limit="+pageSize+"&offset="+offset+(filter?"&status="+encodeURIComponent(filter):"")),
   apiRequest<JobHealth[]>("operations/health")
  ]).then(([a,h])=>{if(live){setData(a);setHealth(h);setError("")}})
   .catch(e=>{if(live)setError(e.message)}).finally(()=>{inFlight=false})};
  load();const timer=setInterval(load,5000);return()=>{live=false;clearInterval(timer)};
 },[open,filter,offset,pageSize]);
 function close(){setOpen(false);setData(null);setHealth([]);setError("");setOffset(0);setFilter("")}
 const active=(data?.active||[]).map(id=>({id,name:health.find(h=>h.id===id)?.name||"Sync job",detail:String(data?.progress[id]?.phase||"Starting")}));
 const attention=health.filter(h=>h.state==="attention").map(h=>({id:h.id,name:h.name,detail:h.consecutive_failures+" consecutive failures or interruptions"}));
 const upcoming=health.filter(h=>h.next_run).sort((a,b)=>Number(a.next_run)-Number(b.next_run)).map(h=>({id:h.id,name:h.name,detail:dateLabel(Number(h.next_run))}));
 return <><button type="button" data-shortcut="activity" className="compact-tool" aria-label="Activity center" title="Activity center" onClick={()=>setOpen(true)}><FeatureIcon name="activity"/><span className="tool-label">Activity center</span></button>
 {open&&<Modal title="Activity center" wide onClose={close}><div className="activity-center">
  {error&&<p role="alert">{error}</p>}
  {!data&&!error?<p role="status">Loading activity…</p>:data&&<>
   <div className="activity-summaries">
    <Summary icon="activity" title="Active jobs" empty="No active jobs." items={active}/>
    <Summary icon="alert" title="Needs attention" empty="No recent job failures." items={attention}/>
    <Summary icon="clock" title="Upcoming schedules" empty="No scheduled runs." items={upcoming}/>
   </div>
   <section className="activity-history"><header><h3>Run history</h3><label>Status
    <select value={filter} onChange={e=>{setData(null);setFilter(e.target.value);setOffset(0)}}>
     <option value="">All statuses</option>{Object.entries(statusNames).map(([value,label])=><option key={value} value={value}>{label}</option>)}
    </select></label></header>
    {data.items.length?<div className="activity-table-wrap"><table className="activity-table">
     <thead><tr><th scope="col">Sync job</th><th scope="col">Status</th><th scope="col">Started</th><th scope="col"><span className="activity-sr-only">Action</span></th></tr></thead>
     <tbody>{data.items.map(r=><tr key={r.id}><td data-label="Sync job"><b>{r.name||"Deleted sync job"}</b></td>
      <td data-label="Status"><span className="activity-badge" data-status={r.status}>{r.status==="running"&&data.progress[r.job_id]?.run_id===r.id&&data.progress[r.job_id]?.phase==="Queued"?"Queued":statusNames[r.status]||r.status}</span></td>
      <td data-label="Started"><small>{dateLabel(r.start)}</small></td><td><a className="tool-action" href={"/ui/sync?run="+encodeURIComponent(r.id)}>View run</a></td>
     </tr>)}</tbody></table></div>:<p>No matching runs.</p>}
    {data.total>0&&<Pagination size={pageSize} page={Math.floor(offset/pageSize)} total={data.total}
     onSize={n=>{setData(null);setPageSize(n);setOffset(0)}} onPage={n=>{setData(null);setOffset(n*pageSize)}}/>}
   </section>
  </>}
 </div></Modal>}</>;
}
