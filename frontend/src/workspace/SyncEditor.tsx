/* eslint-disable @typescript-eslint/no-explicit-any -- Legacy API payloads contain heterogeneous fields. */
import { useEffect, useState, type FormEvent } from "react";
import { Box, Button, Input, Stack, Text, Heading, NativeSelect } from "@chakra-ui/react";
import { apiRequest } from "../api";
import { InlineSource } from "../files/InlineSource";

type Row = Record<string, any>;
const days = ["mon","tue","wed","thu","fri","sat","sun"];
const ruleKeys = ["min_size_mib","max_size_mib","min_age_minutes","max_age_minutes"];
function Select({label,value,options,onChange}:{label:string;value:string;options:[string,string][];onChange:(v:string)=>void}) {
  return <Box><Text mb="1">{label}</Text><NativeSelect.Root><NativeSelect.Field aria-label={label} value={value} onChange={e=>onChange(e.target.value)}>{options.map(([v,l])=><option key={v} value={v}>{l}</option>)}</NativeSelect.Field><NativeSelect.Indicator /></NativeSelect.Root></Box>;
}
export function SyncEditor({job,onClose,onSaved}:{job:Row|null;onClose:()=>void;onSaved:()=>void}) {
  const [dirs,setDirs]=useState<Row[]>([]),[mounts,setMounts]=useState<Row[]>([]),[sources,setSources]=useState<Row[]>([]);
  const [form,setForm]=useState<Row>(()=>({
    name:"",sync_mode:"one_way",automatic:false,priority:1,parallel_transfers:1,
    verify_transfers:true,verify_contents:false,watch_enabled:false,watch_delay:60,retry_attempts:3,retry_delay:1,
    reserve_mib:0,trash_retention_days:0,delete_extras:false,include_patterns:"",exclude_patterns:"",
    ...job, enabled:!!(job?.cron||job?.interval), scheduleMode:job?.schedule_ui?.mode|| (job?.cron?"cron":"daily"),
    every:job?.schedule_ui?.every||1,time:job?.schedule_ui?.time||"02:00",
    monthday:job?.schedule_ui?.monthday||1,cronInput:job?.schedule_ui?.cron||job?.cron||"",
    days:job?.schedule_ui?.days||days.map(()=>true),file_rules:job?.file_rules||{},bandwidth:job?.bandwidth||{}
  }));
  const [from,setFrom]=useState(job?.source_directory?"dir:"+job.source_directory:job?"existing:source":"");
  const [to,setTo]=useState(job?.dest_directory?"dir:"+job.dest_directory:job?"existing:dest":"");
  const [newDir,setNewDir]=useState<"source"|"dest"|null>(null);
  const [dirForm,setDirForm]=useState({name:"",source:"",path:"/"});
  const [error,setError]=useState(""),[busy,setBusy]=useState(false);
  useEffect(()=>{Promise.all([apiRequest<Row[]>("directories"),apiRequest<Row[]>("mounts"),apiRequest<Row[]>("connections")])
    .then(([d,m,s])=>{setDirs(d);setMounts(m);setSources(s)}).catch(e=>setError(e.message))},[]);
  const update=(key:string,value:unknown)=>setForm((f:Row)=>({...f,[key]:value}));
  const field=(label:string,key:string,type="text",min?:number,max?:number)=><Box><Text mb="1">{label}</Text><Input aria-label={label} type={type} min={min} max={max} required={type==="number"} value={form[key]??""} onChange={e=>update(key,type==="number"?Number(e.target.value):e.target.value)}/></Box>;
  const check=(label:string,key:string)=><label><input type="checkbox" checked={!!form[key]} onChange={e=>update(key,e.target.checked)}/> {label}</label>;
  const options:[string,string][]=[["","Choose a directory"],...dirs.map(d=>["dir:"+d.id,d.name] as [string,string]),...mounts.filter(m=>m.available).map(m=>["local:"+m.id,"Local · "+m.id] as [string,string]),...sources.map(s=>["remote:"+s.id,s.protocol+" · "+s.name] as [string,string])];
  if(job){options.push(["existing:source","Current source · "+(job.source_path||"/")],["existing:dest","Current destination · "+(job.dest_path||"/")]);}
  async function createDirectory(){
    try{
      const [kind,id]=dirForm.source.split(":");
      if(!id||!dirForm.name.trim())throw Error("Choose a source and enter a directory name.");
      const data={name:dirForm.name.trim(),path:dirForm.path,mount:kind==="local"?id:null,connection_id:kind==="remote"?id:null};
      const result=await apiRequest<{id:string}>("directories","POST",data);
      setDirs(d=>[...d,{...data,id:result.id}]);(newDir==="source"?setFrom:setTo)("dir:"+result.id);
      setNewDir(null);setDirForm({name:"",source:"",path:"/"});setError("");
    }catch(e){setError((e as Error).message)}
  }
  function location(value:string):Row {
    const [kind,id]=value.split(":");
    if(kind==="existing"&&job)return id==="source"?{mount:job.source_mount,remote:job.source_connection,path:job.source_path}:{mount:job.dest_mount,remote:job.dest_connection,path:job.dest_path};
    if(kind==="dir"){const d=dirs.find(x=>x.id===id);if(!d)throw Error("Directory is unavailable.");return {id:d.id,mount:d.mount,remote:d.connection_id,path:d.path}}
    return {mount:kind==="local"?id:null,remote:kind==="remote"?id:null,path:""};
  }
  async function save(e:FormEvent) {
    e.preventDefault();setError("");
    try {
      if(!from||!to)throw Error("Choose both folders.");
      const a=location(from),b=location(to),two=form.sync_mode==="two_way";
      const clean=(p:string)=>String(p||"").split("/").filter(Boolean).join("/");
      const ap=clean(a.path),bp=clean(b.path);
      if((a.remote||a.mount)===(b.remote||b.mount)&&(!ap||!bp||ap===bp||ap.startsWith(bp+"/")||bp.startsWith(ap+"/")))throw Error("Choose separate folders that do not contain each other.");
      if(b.remote&&!sources.some(s=>s.id===b.remote&&["sftp","smb","webdav"].includes(s.protocol)))throw Error("This source cannot be used as a destination.");
      if(two&&a.remote&&!sources.some(s=>s.id===a.remote&&["sftp","smb","webdav"].includes(s.protocol)))throw Error("Two-way sync requires a writable source.");
      if(b.remote&&!two&&(form.delete_extras||form.trash_retention_days))throw Error("Mirror and Trash retention require a local destination.");
      if(a.remote&&!two&&form.watch_enabled)throw Error("Monitoring requires a local source.");
      if(!form.name.trim())throw Error("Enter a sync job name.");
      const [h,m]=String(form.time||"02:00").split(":").map(Number);
      const selected=days.filter((_,i)=>form.days[i]),dow=selected.length===7?"*":selected.join(",");
      const mode=form.scheduleMode;
      if(form.enabled&&!["monthly","cron"].includes(mode)&&!selected.length)throw Error("Select at least one weekday.");
      const cron=mode==="cron"?form.cronInput:mode==="minutes"?`*/${form.every} * * * ${dow}`:mode==="hours"?`${m} */${form.every} * * ${dow}`:mode==="monthly"?`${m} ${h} ${form.monthday} * *`:`${m} ${h} * * ${dow}`;
      if(form.enabled&&String(cron).trim().split(/\s+/).length!==5)throw Error("Enter all five cron fields.");
      if(form.delete_extras&&!two&&!window.confirm("Mirror moves destination-only files to Cink Trash. An empty source can remove all matching files. Save this job?"))return;
      if(form.trash_retention_days>0&&form.trash_retention_days!==(job?.trash_retention_days||0)&&!window.confirm("Expired Trash folders will be permanently deleted. Enable cleanup?"))return;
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
  return <Box borderWidth="1px" rounded="xl" p="5" bg="bg.panel"><Stack as="form" gap="3" onSubmit={save}>
    <Heading size="lg">{job?"Edit sync job":"New sync job"}</Heading>
    {error&&<Text role="alert" color="fg.error">{error}</Text>}
    {field("Sync job name","name")}
    <Select label="Sync direction" value={form.sync_mode} options={[["one_way","One-way sync"],["two_way","Two-way sync"]]} onChange={v=>update("sync_mode",v)}/>
    <Select label={form.sync_mode==="two_way"?"Left folder":"Source directory"} value={from} options={options} onChange={setFrom}/>
    <Button type="button" size="sm" variant="outline" onClick={()=>setNewDir("source")}>Add source directory</Button>
    <Select label={form.sync_mode==="two_way"?"Right folder":"Destination directory"} value={to} options={options} onChange={setTo}/>
    <Button type="button" size="sm" variant="outline" onClick={()=>setNewDir("dest")}>Add destination directory</Button>
    {newDir&&<Stack borderWidth="1px" rounded="lg" p="3" gap="2">
      <Heading size="sm">New directory</Heading>
      <Input aria-label="Directory name" placeholder="Directory name" value={dirForm.name} onChange={e=>setDirForm({...dirForm,name:e.target.value})}/>
      <Select label="Storage source" value={dirForm.source} options={options.filter(([v])=>v.startsWith("local:")||v.startsWith("remote:")||!v)} onChange={source=>setDirForm({...dirForm,source})}/>
      <Input aria-label="Folder path" value={dirForm.path} onChange={e=>setDirForm({...dirForm,path:e.target.value})}/>
      <InlineSource onCreated={id=>{setSources(s=>[...s,{id,name:"New source",protocol:"remote"}]);setDirForm({...dirForm,source:"remote:"+id})}}/>
      <Button type="button" onClick={()=>void createDirectory()}>Save directory</Button><Button type="button" variant="outline" onClick={()=>setNewDir(null)}>Cancel</Button>
    </Stack>}
    {form.sync_mode==="two_way"?<Text>Two-way sync preserves conflicts and never propagates deletions.</Text>:<>
      {check("Mirror · move destination-only files to Trash","delete_extras")}
      {check("Compare local file contents","verify_contents")}
      {check("Monitor local source folder","watch_enabled")}
      {field("Quiet period (seconds)","watch_delay","number",10,86400)}
      {field("Parallel transfers","parallel_transfers","number",1,4)}
      {field("Maximum attempts","retry_attempts","number",1,8)}
      {field("Retry delay (seconds)","retry_delay","number",1,60)}
      {field("Trash retention (days)","trash_retention_days","number",0,3650)}
    </>}
    {check("Verify transferred files","verify_transfers")}
    {field("Minimum free space (MiB)","reserve_mib","number",0,1048576)}
    <Select label="Queue priority" value={String(form.priority)} options={[["0","Low"],["1","Normal"],["2","High"]]} onChange={v=>update("priority",Number(v))}/>
    {check("Run automatically","enabled")}
    {form.enabled&&<>
      <Select label="Repeat" value={form.scheduleMode} options={["daily","weekly","monthly","minutes","hours","cron"].map(v=>[v,v])} onChange={v=>update("scheduleMode",v)}/>
      {["minutes","hours"].includes(form.scheduleMode)&&field("Every","every","number",1,59)}
      {["daily","weekly","monthly","hours"].includes(form.scheduleMode)&&field("Time","time","time")}
      {form.scheduleMode==="monthly"&&field("Day of month","monthday","number",1,28)}
      {!["monthly","cron"].includes(form.scheduleMode)&&<Box>{days.map((d,i)=><label key={d}><input type="checkbox" checked={!!form.days[i]} onChange={e=>update("days",form.days.map((v:boolean,k:number)=>k===i?e.target.checked:v))}/> {d} </label>)}</Box>}
      {form.scheduleMode==="cron"&&field("Cron expression","cronInput")}
    </>}
    <details><summary>File filters and bandwidth</summary><Stack gap="3">
      {field("Include patterns","include_patterns")}{field("Exclude patterns","exclude_patterns")}
      {["extensions",...ruleKeys].map(k=><Box key={k}><Text>{k.replaceAll("_"," ")}</Text><Input type={k==="extensions"?"text":"number"} min="0" step="any" value={form.file_rules[k]??""} onChange={e=>update("file_rules",{...form.file_rules,[k]:k==="extensions"?e.target.value:e.target.value===""?null:Number(e.target.value)})}/></Box>)}
      {["rate_kib","scheduled_kib","start","end"].map(k=><Box key={k}><Text>{k.replaceAll("_"," ")}</Text><Input type={k==="start"||k==="end"?"time":"number"} min="0" value={form.bandwidth[k]??""} onChange={e=>update("bandwidth",{...form.bandwidth,[k]:k==="start"||k==="end"?e.target.value:e.target.value===""?null:Number(e.target.value)})}/></Box>)}
    </Stack></details>
    <Button type="submit" disabled={busy}>Save sync job</Button><Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
  </Stack></Box>;
}

