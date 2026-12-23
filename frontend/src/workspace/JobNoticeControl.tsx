import {useEffect,useState} from "react";
import {apiRequest} from "../api";
import {FeatureIcon} from "../FeatureIcon";
import {waitForOperation} from "../files/sourceRequest";
const types=["success","error","analyzed","cancelled"];
export function JobNoticeControl({jobId}:{jobId:string}){
 const [override,setOverride]=useState(false),[selected,setSelected]=useState<string[]>([]),[message,setMessage]=useState("");
 const [ready,setReady]=useState(false),[saving,setSaving]=useState(false);
 useEffect(()=>{let live=true;void apiRequest<{types:string[]|null}>("jobs/"+jobId+"/notifications").then(r=>{
  if(live){setOverride(r.types!==null);setSelected(r.types||[]);setReady(true)}
 }).catch(e=>{if(live)setMessage(e.message)});return()=>{live=false}},[jobId]);
 async function save(nextOverride:boolean,nextSelected:string[]){
  if(!ready||saving)return;
  const previous={override,selected};
  setOverride(nextOverride);setSelected(nextSelected);setSaving(true);setMessage("");
  try{await waitForOperation(()=>apiRequest("jobs/"+jobId+"/notifications","PUT",{types:nextOverride?nextSelected:null}))}
  catch(e){setOverride(previous.override);setSelected(previous.selected);setMessage((e as Error).message)}
  finally{setSaving(false)}
 }
 return <details className="operations-tools"><summary><FeatureIcon name="activity"/>Job notifications</summary>
 <div className="job-notice-options">
 <label className="switch"><input type="checkbox" disabled={!ready||saving} checked={override} onChange={e=>void save(e.target.checked,selected)}/><span className="switch-track" aria-hidden="true"/>Override global event preferences</label>
 {override&&<div className="job-notice-events">{types.map(t=><label className="switch" key={t}><input type="checkbox" disabled={saving} checked={selected.includes(t)} onChange={e=>void save(true,e.target.checked?[...selected,t]:selected.filter(x=>x!==t))}/><span className="switch-track" aria-hidden="true"/>{t[0].toUpperCase()+t.slice(1)}</label>)}</div>}
 </div>
 {message&&<p role="alert">{message}</p>}
 </details>
}
