/* eslint-disable @typescript-eslint/no-explicit-any -- Legacy API payloads contain heterogeneous fields. */
import { useEffect, useRef, useState, type FormEvent } from "react";
import { createPortal } from "react-dom";
import { Box, Button, Input, Stack, Text, Heading } from "@chakra-ui/react";
import { apiRequest } from "../api";
import { DirectoryModal, type Mount, type Connection, type Directory } from "../files/Directories";
import { hourlyCronField, schedule } from "./schedule";
import { CloseIcon } from "../CloseIcon";
import {useWorkspaceSession} from "../sessionContext";
import type { GuideValues } from "./SyncGuide";
import {ConflictPolicyControl, normalizeConflictPolicy} from "./ConflictPolicyControl";
import {DirectoryPicker} from "./DirectoryPicker";
import {Modal} from "../Modal";
import {notify} from "../notifications";
import {BandwidthControl,bandwidthError,normalizeBandwidth} from "./BandwidthControl";
import "./template-dialog.css";

type Row = Record<string, any>;
const days = ["mon","tue","wed","thu","fri","sat","sun"];
const ruleKeys = ["min_size_mib","max_size_mib","min_age_minutes","max_age_minutes"];
function Select({label,value,options,onChange}:{label:string;value:string;options:[string,string][];onChange:(v:string)=>void}) {
  return <Box><Text mb="1">{label}</Text><select aria-label={label} value={value} onChange={e=>onChange(e.target.value)}>{options.map(([v,l])=><option key={v} value={v}>{l}</option>)}</select></Box>;
}
export function SyncEditor({job,initial,onClose,onSaved,timezone="UTC"}:{job:Row|null;initial?:GuideValues;onClose:()=>void;onSaved:()=>void;timezone?:string}) {
  const role=useWorkspaceSession()?.role;
  const canAddDirectory=role==="admin"||role==="network";
  const dialog=useRef<HTMLDialogElement>(null);
  useEffect(()=>{const d=dialog.current;d?.showModal();return()=>d?.close()},[]);
  const [dirs,setDirs]=useState<Directory[]>([]),[mounts,setMounts]=useState<Mount[]>([]),[sources,setSources]=useState<Connection[]>([]);
  const [form,setForm]=useState<Row>(()=>({
    automatic:true,priority:1,parallel_transfers:1,conflict_policy:"location_a",
    verify_transfers:true,verify_contents:false,watch_enabled:false,watch_delay:60,retry_attempts:3,retry_delay:1,
    reserve_mib:0,trash_retention_days:0,include_patterns:"",exclude_patterns:"",
    ...initial?.settings,name:initial?.name||"",sync_mode:initial?.mode==="two_way"?"two_way":"one_way",delete_extras:initial?.mode==="mirror",
    ...job, enabled:!!(job&&(job.cron||job.interval)), scheduleMode:job?.schedule_ui?.mode|| (job?.cron?"cron":job?.interval?"minutes":"monthly"),
    every:job?.schedule_ui?.every||1,time:job?.schedule_ui?.time||"02:00",
    monthday:job?.schedule_ui?.monthday||1,cronInput:job?.schedule_ui?.cron||job?.cron||"",
    days:job?.schedule_ui?.days||days.map(()=>true),file_rules:job?.file_rules||{},bandwidth:normalizeBandwidth((job?.bandwidth||initial?.settings?.bandwidth||{}) as Parameters<typeof normalizeBandwidth>[0])
  }));
  const [from,setFrom]=useState(job?.source_directory?"dir:"+job.source_directory:job?"existing:source":initial?.from||"");
  const [to,setTo]=useState(job?.dest_directory?"dir:"+job.dest_directory:job?"existing:dest":initial?.to||"");
  const [newDir,setNewDir]=useState<"source"|"dest"|null>(null);
  const [error,setError]=useState(""),[busy,setBusy]=useState(false);
  const [templateName,setTemplateName]=useState(""),[templateOpen,setTemplateOpen]=useState(false);
 const [templateError,setTemplateError]=useState(""),[templateBusy,setTemplateBusy]=useState(false);
 function openTemplate(){setTemplateName("");setTemplateError("");setTemplateOpen(true)}
 function closeTemplate(){if(!templateBusy){setTemplateOpen(false);setTemplateError("")}}
 function reference(value:string,side:"source"|"dest"){
  if(value.startsWith("dir:")||value.startsWith("local:"))return value;
  if(value!=="existing:"+side)return null;
  const mount=side==="source"?job?.source_mount:job?.dest_mount;
  const path=side==="source"?job?.source_path:job?.dest_path;
  return mount&&!String(path||"").split("/").filter(Boolean).length?"local:"+mount:null;
 }
  async function saveTemplate(){
  if(!templateName.trim())return;
  setTemplateBusy(true);setTemplateError("");
  try{await apiRequest("operations/templates","POST",{name:templateName.trim(),settings:{...form,
    source_ref:reference(from,"source"),dest_ref:reference(to,"dest")}});
    setTemplateOpen(false);setTemplateName("");notify("Template saved.");
  }catch(e){setTemplateError((e as Error).message)}finally{setTemplateBusy(false)}
  }
  const [confirmation,setConfirmation]=useState<{title:string;message:string;resolve:(v:boolean)=>void}|null>(null);
  function confirmChange(title:string,message:string){return new Promise<boolean>(resolve=>setConfirmation({title,message,resolve}))}
  function finishConfirmation(value:boolean){confirmation?.resolve(value);setConfirmation(null)}
  useEffect(()=>{Promise.all([apiRequest<Directory[]>("directories"),apiRequest<Mount[]>("mounts"),apiRequest<Connection[]>("connections")])
    .then(([d,m,s])=>{setDirs(d);setMounts(m);setSources(s)}).catch(e=>setError(e.message))},[]);
  const update=(key:string,value:unknown)=>setForm((f:Row)=>({...f,[key]:value}));
  const field=(label:string,key:string,type="text",min?:number,max?:number)=><Box className={key==="retry_delay"||key==="reserve_mib"?"compact-safety-field":undefined}><Text mb="1">{label}</Text><Input aria-label={label} type={type} min={min} max={max} required={type==="number"||key==="name"} value={form[key]??""} onChange={e=>update(key,type==="number"?Number(e.target.value):e.target.value)}/></Box>;
  const check=(label:string,key:string)=><label className="switch"><input type="checkbox" checked={!!form[key]} onChange={e=>update(key,e.target.checked)}/><span className="switch-track" aria-hidden="true"/>{label}</label>;
  const available=dirs.filter(d=>d.connection_id?sources.some(s=>s.id===d.connection_id):mounts.some(m=>m.id===d.mount&&m.available));
  const options:[string,string][]=[["","Choose directory"],...available.map(d=>["dir:"+d.id,d.name+" · "+(d.mount||sources.find(s=>s.id===d.connection_id)?.name||"")+"/"+d.path.replace(/^\/+/,"")] as [string,string]),...mounts.filter(m=>m.available&&!available.some(d=>d.mount===m.id&&!d.path.split("/").filter(Boolean).length)).map(m=>["local:"+m.id,"Local · "+m.id] as [string,string])];
  if(job){options.push(["existing:source","Current source · "+(job.source_path||"/")],["existing:dest","Current destination · "+(job.dest_path||"/")]);}
  function location(value:string):Row {
    const [kind,id]=value.split(":");
    if(kind==="existing"&&job)return id==="source"?{mount:job.source_mount,remote:job.source_connection,path:job.source_path}:{mount:job.dest_mount,remote:job.dest_connection,path:job.dest_path};
    if(kind==="dir"){const d=dirs.find(x=>x.id===id);if(!d)throw Error("Directory is unavailable.");return {id:d.id,mount:d.mount,remote:d.connection_id,path:d.path}}
    return {mount:kind==="local"?id:null,remote:kind==="remote"?id:null,path:""};
  }
  function directoryOptions(side:"source"|"dest"){
    return options.filter(([value])=>value&&(!value.startsWith("existing:")||value==="existing:"+side)).map(([value])=>{
      const loc=location(value),mount=mounts.find(m=>m.id===loc.mount),source=sources.find(s=>s.id===loc.remote);
      const path=String(loc.path||"/"),base=mount?.path.replace(/[\\/]+$/,"");
      const fullPath=base?base+(path==="/"?"":"/"+path.replace(/^\/+/, "")):source?source.name+" · "+path:path;
      return {value,label:dirs.find(d=>"dir:"+d.id===value)?.name||(value.startsWith("existing:")?"Current "+(side==="source"?"source":"destination"):mount?.id||"Local"),
        endpoint:loc.remote?"remote:"+loc.remote:"local:"+loc.mount,path,fullPath,
        protocol:source?.protocol.toUpperCase()||"Local",writable:!loc.remote||["sftp","smb","webdav"].includes(source?.protocol||"")};
    }).filter(o=>side==="source"||o.writable);
  }
  async function save(e:FormEvent) {
    e.preventDefault();setError("");
    try {
      const bandwidthIssue=bandwidthError(form.bandwidth);
      if(bandwidthIssue)throw Error(bandwidthIssue);
      if(!from||!to)throw Error("Choose both directories.");
      const a=location(from),b=location(to),two=form.sync_mode==="two_way";
      const clean=(p:string)=>String(p||"").split("/").filter(Boolean).join("/");
      const ap=clean(a.path),bp=clean(b.path);
      if((a.remote||a.mount)===(b.remote||b.mount)&&(!ap||!bp||ap===bp||ap.startsWith(bp+"/")||bp.startsWith(ap+"/")))throw Error("Choose separate directories that do not contain each other.");
      if(b.remote&&!sources.some(s=>s.id===b.remote&&["sftp","smb","webdav"].includes(s.protocol)))throw Error("This source cannot be used as a destination.");
      if(two&&a.remote&&!sources.some(s=>s.id===a.remote&&["sftp","smb","webdav"].includes(s.protocol)))throw Error("Two-way sync requires a writable source.");
      if(b.remote&&!two&&(form.delete_extras||form.trash_retention_days))throw Error("Mirror and Trash retention require a local destination.");
      if(a.remote&&!two&&form.watch_enabled)throw Error("Monitoring requires a local source.");
      if(!form.name.trim())throw Error("Enter a sync job name.");
      const selected=days.filter((_,i)=>form.days[i]);
      const mode=form.scheduleMode;
      if(form.enabled&&!["monthly","cron"].includes(mode)&&!selected.length)throw Error("Select at least one weekday.");
      if(form.enabled&&["minutes","hours"].includes(mode)&&(!Number.isInteger(Number(form.every))||Number(form.every)<1||Number(form.every)>(mode==="hours"?24:59)))throw Error("Enter a valid repeat interval.");
      const cron=expression(form);
      if(form.enabled&&String(cron).trim().split(/\s+/).length!==5)throw Error("Enter all five cron fields.");
      if(form.delete_extras&&!two&&!await confirmChange("Save mirror job?","Manual and scheduled runs will remove destination-only files, including files Cink Stor never copied. Recover them from .cink-trash. An empty source can remove all matching files."))return;
      if(form.trash_retention_days>0&&form.trash_retention_days!==(job?.trash_retention_days||0)&&!await confirmChange("Enable automatic Trash cleanup?","Expired Cink Stor Trash run folders will be permanently deleted, including anything added inside them."))return;
      setBusy(true);
      const payload={...form,name:form.name.trim(),source_type:a.remote?"connection":"local",source_connection:a.remote||null,source_mount:a.mount||null,
        source_directory:a.id||null,source_path:ap,dest_directory:b.id||null,dest_mount:b.mount||"",dest_connection:b.remote||null,dest_path:bp,
        interval:0,cron:form.enabled?cron:"",automatic:!!form.enabled,enabled:!!form.enabled&&(!job||!!job.enabled||!(job.cron||job.interval)),
        schedule_ui:{mode,every:form.every,time:form.time,monthday:form.monthday,cron:form.cronInput,days:form.days},
        delete_extras:two?false:!!form.delete_extras,watch_enabled:two?false:!!form.watch_enabled,trash_retention_days:two?0:form.trash_retention_days};
      await apiRequest(job?"jobs/"+job.id:"jobs",job?"PUT":"POST",payload);
      onSaved();onClose();
    }catch(e){setError((e as Error).message)}finally{setBusy(false)}
  }
  return createPortal(<dialog aria-label={job?"Edit sync job":"New sync job"} ref={dialog} className="dashboard-dialog sync-editor-dialog" onCancel={onClose}>
    <header><Heading size="lg">{job?"Edit sync job":"New sync job"}</Heading><button type="button" aria-label="Close" onClick={onClose}><CloseIcon/></button></header>
    <Stack as="form" className="job-editor" gap="3" onSubmit={save}>
    {error&&<Text role="alert" color="fg.error">{error}</Text>}
    <section className="sync-mode-options"><h3>Sync direction</h3>{[["one_way","One-way sync","Copy changes from source to destination.","M5 12h14m-6-6 6 6-6 6"],["two_way","Two-way sync","Share changes between both folders.","M4 7h13l-3-3m3 3-3 3M20 17H7l3 3m-3-3 3-3"]].map(([value,title,description,path])=><label className="sync-mode-card" key={value}><input type="radio" name="sync_mode" checked={form.sync_mode===value} onChange={()=>update("sync_mode",value)}/><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" aria-hidden="true"><path d={path}/></svg><span><b>{title}</b><small>{description}</small></span></label>)}</section>
    <Box><Text mb="1">Sync job name</Text><Input aria-label="Sync job name" required placeholder="Weekly media backup" value={form.name} onChange={e=>update("name",e.target.value)}/></Box>
    {form.sync_mode==="two_way"&&<small className="info-note">Two-way sync restores missing files from the other location. Deletions are never propagated. Files are verified and transferred sequentially. Interrupted files can be retried on the next run.</small>}
    <div className="directory-choice"><DirectoryPicker label={form.sync_mode==="two_way"||form.delete_extras?"Location A":"Source directory"} value={from} options={directoryOptions("source")} onChange={setFrom}/>
    {canAddDirectory&&<button type="button" className="link" onClick={()=>setNewDir("source")}>＋ Add directory</button>}</div>
    <div className="directory-choice"><DirectoryPicker label={form.sync_mode==="two_way"||form.delete_extras?"Location B":"Destination directory"} value={to} options={directoryOptions("dest")} onChange={setTo}/>
    {canAddDirectory&&<button type="button" className="link" onClick={()=>setNewDir("dest")}>＋ Add directory</button>}</div>
    <small className="info-note">{form.sync_mode==="two_way"?"Both directories can use local storage, SFTP, SMB or WebDAV.":"Remote destinations support SFTP, SMB and WebDAV. Mirror and Trash retention require a local destination."}</small>
    <section className="box sync-settings-box"><h3>Sync settings</h3>
    {form.sync_mode==="two_way"&&<ConflictPolicyControl value={normalizeConflictPolicy(form.conflict_policy)} onChange={v=>update("conflict_policy",v)}/>}
    {form.delete_extras&&form.sync_mode!=="two_way"&&<small className="info-note">Mirror copies Location A to Location B. Eligible files found only in B move to Trash.</small>}
    <Select label="Queue priority" value={String(form.priority)} options={[["0","Low"],["1","Normal"],["2","High"]]} onChange={v=>update("priority",Number(v))}/>
    <small className="info-note">Higher priority jobs run first when multiple jobs are waiting. Running jobs finish before the next begins.</small>
    {form.sync_mode==="two_way"?null:<>
      <fieldset className="connection-count"><legend>Simultaneous file transfers</legend><div>{[1,2,3,4].map(n=><label key={n}><input type="radio" name="parallel_transfers" checked={form.parallel_transfers===n} onChange={()=>update("parallel_transfers",n)}/><span>{n}</span></label>)}</div></fieldset>
      <small className="info-note">Higher values use more connections and disk bandwidth. Mirror removals wait for all transfers to succeed.</small>
      {check("Compare local file contents","verify_contents")}
      <small className="info-note">Read equal-size local files to detect changes even when timestamps match. This adds disk reads.</small>
      {check("Monitor local source directory","watch_enabled")}
      {field("Quiet period in seconds","watch_delay","number",10,86400)}
      <small className="info-note">Local directories are checked every 15 seconds. A sync starts after changes settle. Monitoring runs independently of the schedule.</small>
    </>}
    <h3>Transfer safety</h3>
    {check("Verify transferred files","verify_transfers")}
    <small className="info-note">Read back each staged file and compare its checksum before publishing. This adds disk or network reads. Two-way conflict detection still compares existing files.</small>
    {form.sync_mode!=="two_way"&&<>{field("Maximum attempts","retry_attempts","number",1,8)}
    {field("Retry delay in seconds","retry_delay","number",1,60)}</>}
    {field("Minimum free space (MiB)","reserve_mib","number",0,1048576)}
    <small className="info-note">Transfers stop when the destination cannot accommodate the file and reserved space.</small>
    {form.sync_mode!=="two_way"&&<>{field("Cink Stor Trash retention in days","trash_retention_days","number",0,3650)}
    <small className="info-note">Zero keeps recovery folders indefinitely. Positive values permanently delete expired run folders, including anything added inside them. Cleanup checks hourly.</small>
    </>}
    {form.sync_mode!=="two_way"&&check("Mirror · Remove destination-only files","delete_extras")}
    {form.sync_mode!=="two_way"&&<small className="info-note">Leave off to copy and keep extra files. Mirror moves matching extras to .cink-trash, even when the source is empty. Hidden files, conflict copies and folders stay in place. Use Analyze to preview removals.</small>}
    </section>
    <section className="box sync-settings-box"><h3>Schedule</h3><small className="info-note">Runs use the server time zone {timezone}.</small>
    {check("Run sync automatically","enabled")}
    {form.enabled&&<>
      <Select label="Repeat" value={form.scheduleMode} options={[["daily","Daily"],["weekly","Weekly"],["monthly","Monthly"],["minutes","Every few minutes"],["hours","Every few hours"],["cron","Advanced cron"]]} onChange={v=>update("scheduleMode",v)}/>
      {["minutes","hours"].includes(form.scheduleMode)&&<div className="pair">{field("Every","every","number",1,form.scheduleMode==="hours"?24:59)}<small>{form.scheduleMode==="minutes"?"Minutes":"Hours"}</small></div>}
      {["daily","weekly","monthly","hours"].includes(form.scheduleMode)&&field(form.scheduleMode==="hours"?"Start time":"Time","time","time")}
      {form.scheduleMode==="hours"&&<small className="info-note">Repeats from the start time on each selected day.</small>}
      {form.scheduleMode==="minutes"&&<small className="info-note">Minute repeats start at minute 00 of each hour. For example, 45 minutes runs at :00 and :45.</small>}
      {form.scheduleMode==="monthly"&&field("Day of month","monthday","number",1,28)}
      {!["monthly","cron"].includes(form.scheduleMode)&&<Box className="days"><small>Allowed weekdays</small>{days.map((d,i)=><label key={d}><input type="checkbox" checked={!!form.days[i]} onChange={e=>update("days",form.days.map((v:boolean,k:number)=>k===i?e.target.checked:v))}/> {d[0].toUpperCase()+d.slice(1)} </label>)}</Box>}
      {form.scheduleMode==="cron"&&<Box><Text>Cron expression</Text><Input placeholder="0 2 * * mon-fri" value={form.cronInput} onChange={e=>update("cronInput",e.target.value)}/></Box>}
      <div className="box"><b>Schedule summary</b><small>{schedule({cron:expression(form)})} · {timezone}</small></div>
    </>}
    </section>
    <details className="bandwidth-section" open={!!(job?.bandwidth?.rate_kib||job?.bandwidth?.scheduled_kib!=null)||undefined}><summary>Bandwidth control</summary>
      <BandwidthControl value={form.bandwidth} onChange={v=>update("bandwidth",v)}/>
    </details>
    <details open={!!(job?.include_patterns||job?.exclude_patterns||Object.values(job?.file_rules||{}).some(v=>v!=null&&v!==''))||undefined}><summary>File filters</summary><Stack gap="2">
      <small className="info-note">One name or directory pattern per line</small>
      {["include","exclude"].map(k=><Box className={k==="exclude"?"filter-exclude":undefined} key={k}><Text>{k==="include"?"Include":"Exclude"}</Text><textarea aria-label={k==="include"?"Include":"Exclude"} value={form[k+"_patterns"]??""} onChange={e=>update(k+"_patterns",e.target.value)}/></Box>)}
      <div className="filter-rule-grid">{["extensions",...ruleKeys].map((k,i)=><Box className={i?"filter-rule-limit":"filter-extensions"} key={k}><Text>{["Extensions","Minimum size (MiB)","Maximum size (MiB)","Minimum age (minutes)","Maximum age (minutes)"][i]}</Text><Input aria-label={["Extensions","Minimum size (MiB)","Maximum size (MiB)","Minimum age (minutes)","Maximum age (minutes)"][i]} placeholder={i===0?"mp4, mkv":undefined} type={i===0?"text":"number"} min="0" step="any" value={form.file_rules[k]??""} onChange={e=>update("file_rules",{...form.file_rules,[k]:i===0?e.target.value:e.target.value===""?null:Number(e.target.value)})}/></Box>)}</div>
      <small className="info-note">Leave limits blank to include all sizes or ages. Files with unknown required metadata are skipped. Mirror applies these rules to destination-only files too.</small>
    </Stack></details>
    <footer className="sync-editor-footer"><Button type="button" variant="outline" onClick={openTemplate}>Save as template</Button><Button type="button" variant="outline" onClick={onClose}>Cancel</Button><Button className="primary" type="submit" disabled={busy}>Save sync job</Button></footer>
  </Stack>{templateOpen&&<Modal title="Save as template" onClose={closeTemplate}><form className="template-dialog-form" onSubmit={e=>{e.preventDefault();e.stopPropagation();void saveTemplate()}}>
    <label>Template name<input autoFocus required maxLength={100} placeholder="e.g. Weekly media backup" value={templateName} onChange={e=>setTemplateName(e.target.value)}/></label>
    <p className="info-note">Save these sync settings and selected directories for future jobs.</p>
    {templateError&&<p role="alert">{templateError}</p>}
    <footer><Button type="button" variant="outline" disabled={templateBusy} onClick={closeTemplate}>Cancel</Button><Button className="primary" type="submit" disabled={templateBusy||!templateName.trim()}>{templateBusy?"Saving…":"Save template"}</Button></footer>
  </form></Modal>}{newDir&&<DirectoryModal existing={null} initialSource={mounts.find(m=>m.available)?"local:"+mounts.find(m=>m.available)!.id:sources.find(s=>newDir!=="dest"||["sftp","smb","webdav"].includes(s.protocol))?"remote:"+sources.find(s=>newDir!=="dest"||["sftp","smb","webdav"].includes(s.protocol))!.id:""} mounts={mounts} connections={sources.filter(s=>newDir!=="dest"||["sftp","smb","webdav"].includes(s.protocol))} onClose={()=>setNewDir(null)} onReload={()=>{void apiRequest<Connection[]>("connections").then(setSources)}} onSaved={id=>{if(id)(newDir==="source"?setFrom:setTo)("dir:"+id);void apiRequest<Directory[]>("directories").then(setDirs)}}/>}{confirmation&&<ConfirmChange title={confirmation.title} message={confirmation.message} onResult={finishConfirmation}/>}</dialog>,document.body);
}

function expression(form:Row){
 const [h,m]=String(form.time||"02:00").split(":").map(Number);
 const selected=days.filter((_,i)=>form.days[i]),dow=selected.length===7?"*":selected.join(",");
 const hours=form.scheduleMode==="hours"&&Number.isInteger(h)&&h>=0&&h<=23&&Number.isInteger(Number(form.every))&&Number(form.every)>=1&&Number(form.every)<=24?hourlyCronField(h,Number(form.every)):String(h);
 return form.scheduleMode==="cron"?form.cronInput:form.scheduleMode==="minutes"?`*/${form.every} * * * ${dow}`:form.scheduleMode==="hours"?`${m} ${hours} * * ${dow}`:form.scheduleMode==="monthly"?`${m} ${h} ${form.monthday} * *`:`${m} ${h} * * ${dow}`;
}
function ConfirmChange({title,message,onResult}:{title:string;message:string;onResult:(value:boolean)=>void}){
 const ref=useRef<HTMLDialogElement>(null);
 useEffect(()=>{const d=ref.current;d?.showModal();return()=>d?.close()},[]);
 return <dialog aria-label={title} ref={ref} className="dashboard-dialog" onCancel={()=>onResult(false)}><header><h2>{title}</h2><button aria-label="Close" onClick={()=>onResult(false)}><CloseIcon/></button></header><p>{message}</p><footer className="sync-editor-footer"><button onClick={()=>onResult(false)}>Cancel</button><button className="primary" onClick={()=>onResult(true)}>Confirm</button></footer></dialog>;
}

