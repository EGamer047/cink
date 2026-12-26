import { useEffect, useRef, useState } from "react";
import { apiRequest } from "../api";
import { Modal } from "../Modal";
import {FeatureIcon} from "../FeatureIcon";
import "./guide.css";
import {DirectoryPicker} from "./DirectoryPicker";
import { DirectoryModal, FolderIcon, type Directory, type Mount, type Connection } from "../files/Directories";
import {ConflictPolicyControl, conflictPolicyLabels, normalizeConflictPolicy} from "./ConflictPolicyControl";
import {useWorkspaceSession} from "../sessionContext";

export type GuideValues = {name:string;from:string;to:string;mode:"copy"|"mirror"|"two_way";settings?:Record<string,unknown>};
type Template = {id:string;name:string;settings:Record<string,unknown>};
function jobSettings(settings?:Record<string,unknown>){
 if(!settings)return undefined;
 const {source_ref:_source,dest_ref:_dest,...rest}=settings;
 void _source;void _dest;
 return rest;
}

export function SyncGuide({onClose,onContinue,onDirect,onSaved,preview=false}:{onClose:()=>void;onContinue:(values:GuideValues)=>void;onDirect:()=>void;onSaved:()=>void;preview?:boolean}) {
 const role=useWorkspaceSession()?.role;
 const canAdd=role==="admin"||role==="network";
 const [adding,setAdding]=useState<"source"|"dest"|null>(null);
 const [mounts,setMounts]=useState<Mount[]>([]),[sources,setSources]=useState<Connection[]>([]);
 const [reload,setReload]=useState(0);
 const [step,setStep]=useState(0),[name,setName]=useState(preview?"Weekly media backup":""),[from,setFrom]=useState(""),[to,setTo]=useState("");
 const [visited,setVisited]=useState(0),[busy,setBusy]=useState(false),[mirrorConfirmed,setMirrorConfirmed]=useState(false);
 const [confirmDelete,setConfirmDelete]=useState(false);
 const [verifyTransfers,setVerifyTransfers]=useState(true);
 const [conflictPolicy,setConflictPolicy]=useState<ReturnType<typeof normalizeConflictPolicy>>("location_a");
 const [mode,setMode]=useState<GuideValues["mode"]>("copy"),[error,setError]=useState(""),[loading,setLoading]=useState(!preview);
 const alertRef=useRef<HTMLParagraphElement>(null);
 useEffect(()=>{if(error&&error!=="Enter a job name.")alertRef.current?.focus()},[error,step]);
 const [templates,setTemplates]=useState<Template[]>([]),[template,setTemplate]=useState("");
 const [templateNotice,setTemplateNotice]=useState("");
 useEffect(()=>{if(preview)return;let live=true;void apiRequest<Template[]>("operations/templates").then(t=>{if(live)setTemplates(t)}).catch(()=>{});return()=>{live=false}},[preview]);
 function applyTemplate(id:string){
  setTemplate(id);setTemplateNotice("");setMirrorConfirmed(false);const t=templates.find(x=>x.id===id);
  if(!t)return;
  const selectedMode=t.settings.sync_mode==="two_way"?"two_way":t.settings.delete_extras?"mirror":"copy";
  setMode(selectedMode);
  setVerifyTransfers(t.settings.verify_transfers!==false);
  setConflictPolicy(normalizeConflictPolicy(t.settings.conflict_policy));
  const src=typeof t.settings.source_ref==="string"?options.find(o=>o.value===t.settings.source_ref):undefined;
  const dst=typeof t.settings.dest_ref==="string"?options.find(o=>o.value===t.settings.dest_ref):undefined;
  const sourceOk=!!src&&(selectedMode!=="two_way"||src.writable);
  const destOk=!!dst&&dst.writable&&(selectedMode!=="mirror"||dst.endpoint.startsWith("local:"));
  setFrom(sourceOk?src.value:"");setTo(destOk?dst.value:"");
  if(!sourceOk||!destOk)setTemplateNotice("Some saved directories are missing or unavailable. Choose the remaining directories in the next step.");
 }
 async function removeTemplate(){try{await apiRequest("operations/templates/"+encodeURIComponent(template),"DELETE");
  setTemplates(t=>t.filter(x=>x.id!==template));setTemplate("");setTemplateNotice("");
 }catch(e){setError((e as Error).message)}}
 const [options,setOptions]=useState<Array<{value:string;label:string;endpoint:string;path:string;writable:boolean}>>([]);
 useEffect(()=>{if(preview)return;let live=true;void Promise.all([apiRequest<Directory[]>("directories"),apiRequest<Mount[]>("mounts"),apiRequest<Connection[]>("connections")])
  .then(([dirs,mounts,sources])=>{if(!live)return;setMounts(mounts);setSources(sources);
   const writable=(id:string|null)=>!id||sources.some(s=>s.id===id&&["sftp","smb","webdav"].includes(s.protocol));
   setOptions([...dirs.filter(d=>d.mount?mounts.some(m=>m.id===d.mount&&m.available):sources.some(s=>s.id===d.connection_id))
    .map(d=>({value:"dir:"+d.id,label:d.name,endpoint:d.mount?"local:"+d.mount:"remote:"+d.connection_id,path:d.path,writable:writable(d.connection_id)})),
    ...mounts.filter(m=>m.available).map(m=>({value:"local:"+m.id,label:"Local · "+m.id,endpoint:"local:"+m.id,path:"/",writable:true}))]);
  }).catch(e=>{if(live)setError(e.message)}).finally(()=>{if(live)setLoading(false)});return()=>{live=false}},[reload,preview]);
 function validate(target:number){
  setError("");
  if(target>=1&&!name.trim()){setError("Enter a job name.");setStep(0);return false}
  if(target>=2){
   const a=options.find(o=>o.value===from),b=options.find(o=>o.value===to);
   if(!a||!b){setError("Choose both directories.");setStep(1);return false}
   const clean=(p:string)=>p.split("/").filter(Boolean).join("/");
   const ap=clean(a.path),bp=clean(b.path);
   if(a.endpoint===b.endpoint&&(!ap||!bp||ap===bp||ap.startsWith(bp+"/")||bp.startsWith(ap+"/"))){setError("Choose separate directories that do not contain each other.");setStep(1);return false}
   if(!b.writable||(mode==="two_way"&&!a.writable)){setError("This mode requires writable directories.");setStep(1);return false}
   if(mode==="mirror"&&b.endpoint.startsWith("remote:")){setError("Mirror requires a local destination.");setStep(1);return false}
  }
  return true;
 }
 function navigate(target:number){if(validate(target)){setStep(target);setVisited(v=>Math.max(v,target))}}
 const displayOptions=options.map(o=>{
  const mount=mounts.find(m=>"local:"+m.id===o.endpoint);
  const protocol=mount?"Local":sources.find(s=>"remote:"+s.id===o.endpoint)?.protocol.toUpperCase();
  const base=mount?.path.replace(/[\\/]$/,"");
  return {...o,protocol,fullPath:base?base+"/"+o.path.replace(/^[/\\]+/,""):o.path||"/"};
 });
 function advanced(){if(validate(2))onContinue({name:name.trim(),from,to,mode,settings:{...jobSettings(templates.find(t=>t.id===template)?.settings),verify_transfers:verifyTransfers,conflict_policy:conflictPolicy}})}
 async function save(){
  if(!validate(2)||mode==="mirror"&&!mirrorConfirmed)return;
  const a=options.find(o=>o.value===from)!,b=options.find(o=>o.value===to)!;
  const endpoint=(o:typeof a)=>{const [kind,id]=o.endpoint.split(":");return {mount:kind==="local"?id:null,remote:kind==="remote"?id:null,path:o.path.split("/").filter(Boolean).join("/"),dir:o.value.startsWith("dir:")?o.value.slice(4):null}};
  const src=endpoint(a),dst=endpoint(b);
  setBusy(true);try{
   await apiRequest("jobs","POST",{...jobSettings(templates.find(t=>t.id===template)?.settings),verify_transfers:verifyTransfers,conflict_policy:conflictPolicy,name:name.trim(),
    source_type:src.remote?"connection":"local",source_mount:src.mount,source_connection:src.remote,source_directory:src.dir,source_path:src.path,
    dest_mount:dst.mount||"",dest_connection:dst.remote,dest_directory:dst.dir,dest_path:dst.path,
    sync_mode:mode==="two_way"?"two_way":"one_way",delete_extras:mode==="mirror",
    enabled:false,automatic:false,cron:"",interval:0});
   onSaved();onClose();
  }catch(e){setError((e as Error).message)}finally{setBusy(false)}
 }
 return <><Modal title="New sync job" onClose={onClose} preview={preview}><div className="operations-tools sync-guide">
  <nav className="guide-steps" aria-label="Job creation steps">{["Job details","Destinations","Review"].map((label,i)=><button key={label} type="button" disabled={i>visited} aria-current={i===step?"step":undefined} data-completed={i<step||undefined} onClick={()=>navigate(i)}><span>{i+1}</span><FeatureIcon name={["details","folder","review"][i]}/>{label}{i<2&&<svg className="guide-step-arrow" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3 12h17m-6-6 6 6-6 6"/></svg>}</button>)}</nav>
  {error&&error!=="Enter a job name."&&step!==1&&<p ref={alertRef} tabIndex={-1} role="alert" className="guide-validation">{error}</p>}
  {step===0&&<>{templates.length>0&&<><div className="template-picker"><label>Start from template<select value={template} disabled={loading} onChange={e=>applyTemplate(e.target.value)}>
   <option value="">No template</option>{templates.map(t=><option key={t.id} value={t.id}>{t.name}</option>)}</select></label>
   {template&&canAdd&&<button type="button" aria-label="Delete selected template" title="Delete selected template" onClick={()=>setConfirmDelete(true)}><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><path d="M3 6h18M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7m4-7v7"/></svg></button>}</div></>}
  {templateNotice&&<p role="status">{templateNotice}</p>}
  {confirmDelete&&<Modal title="Delete selected template?" onClose={()=>setConfirmDelete(false)}><div className="operations-tools"><p className="info-note">This removes the saved template.</p><footer><button onClick={()=>setConfirmDelete(false)}>Cancel</button><button className="primary" onClick={()=>{setConfirmDelete(false);void removeTemplate()}}>Delete template</button></footer></div></Modal>}
  <label>Job name<input aria-label="Job name" aria-invalid={error==="Enter a job name."} value={name} maxLength={100} onChange={e=>{setName(e.target.value);if(error==="Enter a job name.")setError("")}} placeholder="Weekly media backup"/>{error==="Enter a job name."&&<small role="alert">{error}</small>}</label>
  <fieldset><legend>Sync mode</legend><div className="guide-mode-grid">{([["copy","Copy","Keep destination-only files."],["mirror","Mirror","Move destination-only files to Cink Stor Trash."],["two_way","Two-way","Share changes between both directories."]] as const)
   .map(([v,label,description])=><label className="guide-mode" key={v}><input type="radio" name="guide-mode" checked={mode===v} onChange={()=>{setMode(v);setMirrorConfirmed(false)}}/><FeatureIcon name={v}/><span><b>{label}</b><small>{description}</small></span></label>)}</div></fieldset></>}
  {step===1&&<>{loading?<p>Loading directories…</p>:!options.length?<p>No available directories. Add mounted storage or a saved directory first.</p>:null}
  {([[mode==="copy"?"Source directory":"Location A",from,setFrom,"source"],[mode==="copy"?"Destination directory":"Location B",to,setTo,"dest"]] as const).map(([label,value,change,side])=><div className="guide-folder" key={label}><DirectoryPicker label={label} value={value} options={displayOptions} onChange={v=>{change(v);setError("")}}/>
   {canAdd&&<button type="button" onClick={()=>setAdding(side)}>＋ Add directory</button>}</div>)}
   {error&&<p ref={alertRef} tabIndex={-1} role="alert" className="guide-validation">{error}</p>}
   {mode==="two_way"&&<ConflictPolicyControl value={conflictPolicy} onChange={setConflictPolicy}/>}
   {mode==="mirror"&&<small className="info-note">Mirror copies Location A to Location B and moves eligible B-only files to Trash.</small>}
   <div className="guide-verify"><label className="switch"><input type="checkbox" checked={verifyTransfers} onChange={e=>setVerifyTransfers(e.target.checked)}/><span className="switch-track" aria-hidden="true"/>Verify transferred files</label><small className="info-note">Read back each staged file and compare its checksum before publishing. This adds disk or network reads. Two-way conflict detection still compares existing files.</small></div></>}
  {step===2&&<><section className="guide-review"><h3><FeatureIcon name="review"/> {name}</h3><div className="guide-review-row"><FeatureIcon name={mode}/><div><small>Sync mode</small><b>{mode==="two_way"?"Two-way":mode==="mirror"?"Mirror":"Copy"}</b></div></div>
   <div className="guide-review-row"><FeatureIcon name="check"/><div><small>Verify transferred files</small><b>{verifyTransfers?"Enabled":"Disabled"}</b></div></div>
   {mode==="two_way"&&<div className="guide-review-row"><FeatureIcon name="conflict"/><div><small>Conflict policy</small><b>{conflictPolicyLabels[conflictPolicy]}</b></div></div>}
   {([[mode==="copy"?"Source directory":"Location A",from],[mode==="copy"?"Destination directory":"Location B",to]] as const).map(([label,value])=>{const o=displayOptions.find(option=>option.value===value);return <div className="guide-review-row guide-endpoint" key={label}>
    <FolderIcon remote={!!o&&!o.endpoint.startsWith("local:")} protocol={o?.protocol?.toLowerCase()}/><div><small>{label}</small><b>{o?.label||"Unavailable directory"}</b><small className="endpoint-path" title={o?.fullPath||o?.path}>{o?.fullPath||o?.path}</small></div>
    {o&&<span className="directory-badge" data-protocol={o.protocol?.toLowerCase()}>{o.protocol|| (o.endpoint.startsWith("local:")?"Local":"Remote")}</span>}
   </div>})}</section>
   {mode==="mirror"&&<label className="guide-warning"><input type="checkbox" checked={mirrorConfirmed} onChange={e=>setMirrorConfirmed(e.target.checked)}/> I understand Mirror can move destination-only files into Cink Stor Trash.</label>}
   <p className="info-note">Save this job for manual runs, or open the full form to configure scheduling and advanced settings.</p></>}
  <footer className="guide-footer">{step===0&&<button className="guide-advanced" onClick={onDirect}>Advanced setting</button>}{step===2&&<button className="guide-advanced" onClick={advanced}>Advanced setting</button>}
   <button onClick={onClose}>Cancel</button>{step>0&&<button onClick={()=>navigate(step-1)}>Back</button>}
   {step===2?<button className="primary" disabled={busy||mode==="mirror"&&!mirrorConfirmed} onClick={()=>void save()}>{busy?"Saving…":"Save job"}</button>:
    <button className="primary" disabled={loading&&step===1} onClick={()=>navigate(step+1)}>Next</button>}</footer>
 </div></Modal>{adding&&<DirectoryModal existing={null} initialSource={mounts.find(m=>m.available)?"local:"+mounts.find(m=>m.available)!.id:""} mounts={mounts} connections={sources.filter(s=>adding==="source"||["sftp","smb","webdav"].includes(s.protocol))} onClose={()=>setAdding(null)} onReload={()=>setReload(n=>n+1)} onSaved={id=>{if(id)(adding==="source"?setFrom:setTo)("dir:"+id);setReload(n=>n+1)}}/>}</>;
}
