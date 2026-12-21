/* eslint-disable @typescript-eslint/no-explicit-any -- Backup API returns heterogeneous settings. */
import { useEffect, useState } from "react";
import { Box, Button, Input, Stack, Text, NativeSelect } from "@chakra-ui/react";
import { apiRequest } from "../api";

type Data = Record<string, any>;
export function RecoveryControls({critical=true,onSaved=()=>{}}:{critical?:boolean;onSaved?:()=>void}) {
 const [data,setData]=useState<Data>({}),[form,setForm]=useState<Data>({}),[password,setPassword]=useState(""),[code,setCode]=useState(""),[key,setKey]=useState(""),[file,setFile]=useState<File|null>(null),[message,setMessage]=useState("");
 const load=()=>apiRequest<Data>("settings/backups").then(d=>{setData(d);setForm(d.settings||{})}).catch(e=>setMessage(e.message));
 useEffect(()=>{void load()},[]);
 const change=(k:string,v:unknown)=>setForm(f=>({...f,[k]:v}));
 async function perform(task:()=>Promise<void>) {try{setMessage("");await task();setPassword("");setCode("");setKey("")}catch(e){setMessage((e as Error).message)}}
 const credentials=()=>({password,code});
 async function download(path:string,name:string) {
  const response=await fetch("/api/"+path,{method:"POST",credentials:"same-origin",headers:{"Content-Type":"application/json","X-Cink-Request":"1"},body:JSON.stringify(credentials())});
  if(!response.ok)throw Error((await response.json().catch(()=>({}))).detail||"Download failed.");
  const url=URL.createObjectURL(await response.blob()),a=document.createElement("a");a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
 }
 async function restore() {
  if(!file||!key)throw Error("Choose a SQLite backup and enter its credential key.");
  if(!window.confirm("Restore on a fresh installation? Your current account will be replaced and you will be signed out. Keep the backup account credentials ready."))return;
  if(file.size>64*1024*1024)throw Error("Backup exceeds 64 MiB.");
  const bytes=new Uint8Array(await file.arrayBuffer());let binary="";
  for(let i=0;i<bytes.length;i+=8192)binary+=String.fromCharCode(...bytes.subarray(i,i+8192));
  await apiRequest("settings/restore","POST",{...credentials(),key,backup:btoa(binary)});location.reload();
 }
 return <Stack gap="3">
  {message&&<Text role="status">{message}</Text>}
  <Text>Backup directory · {data.directory||"Unavailable"}</Text>
  <label><input type="checkbox" checked={!!form.enabled} onChange={e=>change("enabled",e.target.checked)}/> Automatic backups</label>
  <NativeSelect.Root><NativeSelect.Field aria-label="Backup frequency" value={form.frequency||"daily"} onChange={e=>change("frequency",e.target.value)}>{["daily","weekly","monthly"].map(v=><option key={v}>{v}</option>)}</NativeSelect.Field><NativeSelect.Indicator/></NativeSelect.Root>
  <Input aria-label="Backup time" type="time" value={form.time||"03:00"} onChange={e=>change("time",e.target.value)}/>
  {form.frequency==="weekly"&&<NativeSelect.Root><NativeSelect.Field aria-label="Weekday" value={form.weekday??0} onChange={e=>change("weekday",Number(e.target.value))}>{["Monday","Tuesday","Wednesday","Thursday","Friday","Saturday","Sunday"].map((v,i)=><option key={v} value={i}>{v}</option>)}</NativeSelect.Field><NativeSelect.Indicator/></NativeSelect.Root>}
  {form.frequency==="monthly"&&<Input aria-label="Day of month" type="number" min={1} max={28} value={form.month_day??1} onChange={e=>change("month_day",Number(e.target.value))}/>}
  <Input aria-label="Archives to retain" type="number" min={1} max={365} value={form.retention??7} onChange={e=>change("retention",Number(e.target.value))}/>
  <Input aria-label="Current password" type="password" autoComplete="current-password" value={password} onChange={e=>setPassword(e.target.value)}/>
  <Input aria-label="Verification code" value={code} onChange={e=>setCode(e.target.value)}/>
  <Button variant="outline" onClick={()=>{if(window.confirm(critical?"Disable verification for critical actions?":"Enable verification for critical actions?"))void perform(async()=>{await apiRequest("settings/critical-verification","PUT",{enabled:!critical,...credentials()});onSaved();setMessage("Verification preference saved.")})}}>{critical?"Disable":"Enable"} critical-action verification</Button>
  <Button onClick={()=>void perform(async()=>{await apiRequest("settings/backups","PUT",{...form,...credentials()});await load();setMessage("Backup settings saved.")})}>Save schedule</Button>
  <Button variant="outline" onClick={()=>void perform(async()=>{await apiRequest("settings/backups/run","POST",credentials());await load();setMessage("Backup created.")})}>Run backup now</Button>
  {(data.archives||[]).map((a:Data)=><Box key={a.name}><Button size="sm" variant="outline" onClick={()=>void perform(()=>download("settings/backups/download?name="+encodeURIComponent(a.name),a.name))}>{a.name}</Button></Box>)}
  <Text>Recovery archives contain the credential key in plain text. Store them securely.</Text>
  <Button onClick={()=>void perform(()=>download("settings/recovery-export","cink-recovery.zip"))}>Download recovery archive</Button>
  <Button variant="outline" onClick={()=>void perform(()=>download("settings/backup","cink-backup.sqlite3"))}>Download database only</Button>
  <Box borderWidth="1px" rounded="lg" p="3"><Stack gap="2"><Text fontWeight="bold">Restore a fresh installation</Text>
   <Text>Restoring replaces your account and signs you out. Use the backup account credentials after restoring.</Text>
   <input aria-label="SQLite backup" type="file" accept=".sqlite3,.sqlite,.db" onChange={e=>setFile(e.target.files?.[0]||null)}/>
   <Input aria-label="Credential key" type="password" autoComplete="off" value={key} onChange={e=>setKey(e.target.value)}/>
   <Button colorPalette="red" onClick={()=>void perform(restore)}>Restore backup</Button>
  </Stack></Box>
 </Stack>;
}

export function AccountControls({username}:{username:string}) {
 const [name,setName]=useState(username),[current,setCurrent]=useState(""),[next,setNext]=useState(""),[message,setMessage]=useState("");
 async function save(kind:"username"|"password") {
  try{await apiRequest("auth/"+kind,"POST",kind==="username"?{username:name,password:current}:{username:name,current_password:current,password:next});setCurrent("");setNext("");setMessage("Account updated.")}
  catch(e){setMessage((e as Error).message)}
 }
 return <Stack gap="2"><Input aria-label="Username" value={name} onChange={e=>setName(e.target.value)}/>
  <Input aria-label="Current password" type="password" autoComplete="current-password" value={current} onChange={e=>setCurrent(e.target.value)}/>
  <Button variant="outline" onClick={()=>void save("username")}>Change username</Button>
  <Input aria-label="New password" type="password" autoComplete="new-password" value={next} onChange={e=>setNext(e.target.value)}/>
  <Button onClick={()=>void save("password")}>Change password</Button>{message&&<Text role="status">{message}</Text>}
 </Stack>;
}

