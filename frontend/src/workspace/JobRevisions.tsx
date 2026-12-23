import {useEffect,useState} from "react";
import {apiRequest} from "../api";
import {FeatureIcon} from "../FeatureIcon";
import {formatDate} from "../dateFormat";
import {readClockPreferences} from "../clockPreferences";
import "./job-history.css";
type Revision={ts:number;changes:Record<string,{before:unknown;after:unknown}>};
export function JobRevisions({jobId}:{jobId:string}){
 const clock=readClockPreferences()||{timezone:"UTC",clock_hours:"24",clock_date:"short"};
 const [rows,setRows]=useState<Revision[]|null>(null),[error,setError]=useState("");
 useEffect(()=>{let live=true;void apiRequest<Revision[]>("jobs/"+jobId+"/revisions").then(r=>{if(live)setRows(r)})
  .catch(e=>{if(live)setError(e.message)});return()=>{live=false}},[jobId]);
 const label=(key:string)=>key.replaceAll("_"," ").replace(/^./,c=>c.toUpperCase());
 function display(value:unknown):string{
  if(value==null||value==="")return "Not set";
  if(typeof value==="boolean")return value?"On":"Off";
  if(Array.isArray(value))return value.length?value.map(display).join(", "):"None";
  if(typeof value==="object"){
   const obj=value as Record<string,unknown>;
   if(typeof obj.mode==="string"&&Array.isArray(obj.days)){
    const days=["Mon","Tue","Wed","Thu","Fri","Sat","Sun"].filter((_,i)=>(obj.days as boolean[])[i]);
    return [label(obj.mode),obj.time&&"At "+obj.time,obj.mode==="monthly"&&obj.monthday&&"Day "+obj.monthday,
     obj.mode!=="monthly"&&days.length&&days.join(", "),obj.mode==="cron"&&obj.cron&&String(obj.cron)].filter(Boolean).join(" · ");
   }
   return Object.entries(obj).map(([k,v])=>label(k)+": "+display(v)).join(" · ")||"None";
  }
  return String(value);
 }
 return <details className="operations-tools"><summary><FeatureIcon name="clock"/>Configuration history</summary>
 {error?<p role="alert">{error}</p>:!rows?<p>Loading…</p>:!rows.length?<p>No recorded changes yet.</p>:
 rows.map((r,i)=><article className="revision-entry" key={i}><header><time dateTime={new Date(r.ts*1000).toISOString()}>{formatDate(new Date(r.ts*1000),clock.timezone,clock.clock_hours,clock.clock_date)}</time></header><div className="revision-changes">{Object.entries(r.changes).map(([key,v])=>
 <div className="revision-change" key={key}><b>{label(key)}</b><span className="revision-after">{display(v.after)}</span><small>Previously · {display(v.before)}</small></div>)}</div></article>)}
 </details>
}
