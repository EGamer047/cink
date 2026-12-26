import {useEffect,useState} from "react";
import {apiRequest} from "../api";
import {FeatureIcon} from "../FeatureIcon";

export function DependencyControl({jobId}:{jobId:string}){
 const [jobs,setJobs]=useState<Array<{id:string;name:string;enabled:boolean|number}>>([]),[parent,setParent]=useState(""),[savedParent,setSavedParent]=useState("");
 const [message,setMessage]=useState(""),[error,setError]=useState(false),[ready,setReady]=useState(false);
 useEffect(()=>{let live=true;void Promise.all([apiRequest<typeof jobs>("jobs"),apiRequest<{parent_id:string|null}>("jobs/"+jobId+"/dependency")])
  .then(([j,d])=>{if(live){setJobs(j);setParent(d.parent_id||"");setSavedParent(d.parent_id||"");setReady(true)}}).catch(e=>{if(live)setMessage(e.message)});return()=>{live=false}},[jobId]);
 async function save(){setError(false);try{await apiRequest("jobs/"+jobId+"/dependency","PUT",{parent_id:parent||null});setSavedParent(parent);setMessage("Dependency saved.")}catch(e){setError(true);setMessage((e as Error).message)}}
 const savedName=jobs.find(j=>j.id===savedParent)?.name||"Unknown job";
 const enabled=jobs.find(j=>j.id===jobId)?.enabled;
 return <details className="operations-tools"><summary><FeatureIcon name="two_way"/>Run after another job{ready&&savedParent&&<small className="dependency-summary"> · {savedName}</small>}</summary>
 {ready&&<p><b>Saved dependency</b> · {savedParent?savedName:"None"}</p>}
 {ready&&savedParent&&enabled!==undefined&&!enabled&&<p role="status">This job is disabled, so the dependency will not run it. Enable automatic runs in the job editor to activate it. Its schedule will also apply.</p>}
  <p className="info-note">When the selected job succeeds, this job runs if enabled. Analyses and individual file retries do not trigger it.</p>
  <label>Preceding job<select value={parent} onChange={e=>setParent(e.target.value)}><option value="">None</option>
  {jobs.filter(j=>j.id!==jobId).map(j=><option key={j.id} value={j.id}>{j.name}</option>)}</select></label>
 <button disabled={!ready} onClick={()=>void save()}>Save dependency</button>{message&&<p className={error?"dependency-error":undefined} role={error?"alert":"status"}>{message}</p>}
 </details>
}
