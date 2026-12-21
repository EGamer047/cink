/* eslint-disable @typescript-eslint/no-explicit-any -- Backup API returns heterogeneous settings. */
import { useEffect, useState, useRef } from "react";
import { Box, Button, Input, Stack, Text, NativeSelect } from "@chakra-ui/react";
import {stampRun} from "../workspace";
import { apiRequest } from "../api";

type Data = Record<string, any>;
export function RecoveryControls({critical=true,recoveryOnly=false,mfa=false,clock}:{critical?:boolean;onSaved?:()=>void;recoveryOnly?:boolean;mfa?:boolean;clock?:{timezone?:string;clock_hours?:string;clock_date?:string}}) {
 const [data,setData]=useState<Data>({}),[form,setForm]=useState<Data>({}),[password,setPassword]=useState(""),[code,setCode]=useState(""),[key,setKey]=useState(""),[file,setFile]=useState<File|null>(null),[message,setMessage]=useState("");
 const load=()=>apiRequest<Data>("settings/backups").then(d=>{setData(d);setForm(d.settings||{})}).catch(e=>setMessage(e.message));
 useEffect(()=>{void load()},[]);
 const change=(k:string,v:unknown)=>setForm(f=>({...f,[k]:v}));

 const current=useRef({password,code,key,file});
 current.current={password,code,key,file};
 const credentials=()=>({password:current.current.password,code:current.current.code});
 async function download(path:string,name:string) {
  const response=await fetch("/api/"+path,{method:"POST",credentials:"same-origin",headers:{"Content-Type":"application/json","X-Cink-Request":"1"},body:JSON.stringify(credentials())});
  if(!response.ok)throw Error((await response.json().catch(()=>({}))).detail||"Download failed.");
  const url=URL.createObjectURL(await response.blob()),a=document.createElement("a");a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
 }
 async function restore() {
  const {file,key}=current.current;
  if(!file||!key)throw Error("Choose a SQLite backup and enter its credential key.");
  if(file.size>64*1024*1024)throw Error("Backup exceeds 64 MiB.");
  const bytes=new Uint8Array(await file.arrayBuffer());let binary="";
  for(let i=0;i<bytes.length;i+=8192)binary+=String.fromCharCode(...bytes.subarray(i,i+8192));
  await apiRequest("settings/restore","POST",{...credentials(),key,backup:btoa(binary)});try{sessionStorage.setItem("cink-restore-signin","yes")}catch{/* storage unavailable */}location.reload();
 }
 const [pending,setPending]=useState<{title:string;action:()=>Promise<void>;restore?:boolean}|null>(null);
 const [restoreConfirmed,setRestoreConfirmed]=useState(false);
 const modal=useRef<HTMLDialogElement>(null);
 useEffect(()=>{if(pending)modal.current?.showModal()},[pending]);
 function close(){setRestoreConfirmed(false);setPending(null);setPassword("");setCode("");setKey("");setFile(null)}
 function ask(title:string,action:()=>Promise<void>,isRestore=false) {
  setMessage("");setPending({title,action,restore:isRestore});
 }
 function execute(title:string,action:()=>Promise<void>) {
  ask(title,action);
 }
 const archive=()=>execute("Download recovery archive",()=>download("settings/recovery-export","cink-recovery.zip"));
 const database=()=>execute("Download database only",()=>download("settings/backup","cink-backup.sqlite3"));
 const stamp=(value:unknown)=>typeof value==="number"?stampRun(value,clock?.timezone||data.timezone||"UTC",clock?.clock_hours||"24",clock?.clock_date||"short"):String(value||"");
 return <Stack gap="4">
 {message&&<Text role="status">{message}</Text>}
 {!recoveryOnly&&<>
 <Text>Schedule recovery archives of your Cink database and credential key.</Text>
 <Box borderWidth="1px" rounded="lg" p="4"><Stack gap="2"><Text fontWeight="bold">Backup location</Text><code>{data.directory||"Unavailable"}</code><Text>Each archive contains the encryption key in plain text. Restrict access to this folder and store transferred copies securely.</Text></Stack></Box>
 <form onSubmit={e=>{e.preventDefault();execute("Confirm backup settings",async()=>{await apiRequest("settings/backups","PUT",{...form,...credentials()});await load();setMessage("Backup settings saved.")})}}><Box borderWidth="1px" rounded="lg" p="4"><Stack gap="3"><Text fontWeight="bold">Automatic schedule</Text>
 <label><input type="checkbox" checked={!!form.enabled} onChange={e=>change("enabled",e.target.checked)}/> Enable automated backups</label>
 <Box className="settings-backup-fields"><label>Frequency<NativeSelect.Root><NativeSelect.Field value={form.frequency||"daily"} onChange={e=>change("frequency",e.target.value)}>{["daily","weekly","monthly"].map(v=><option key={v} value={v}>{v[0].toUpperCase()+v.slice(1)}</option>)}</NativeSelect.Field><NativeSelect.Indicator/></NativeSelect.Root></label>
 {form.frequency==="weekly"&&<label>Day of week<select value={form.weekday??0} onChange={e=>change("weekday",Number(e.target.value))}>{["Monday","Tuesday","Wednesday","Thursday","Friday","Saturday","Sunday"].map((v,i)=><option key={v} value={i}>{v}</option>)}</select></label>}
 {form.frequency==="monthly"&&<label>Day of month<Input type="number" required min={1} max={28} value={form.month_day??1} onChange={e=>change("month_day",Number(e.target.value))}/></label>}
 <label>Backup time<Input type="time" required value={form.time||"03:00"} onChange={e=>change("time",e.target.value)}/></label>
 <label>Archives to keep<Input type="number" required min={1} max={365} value={form.retention??7} onChange={e=>change("retention",Number(e.target.value))}/></label></Box>
 <small>Time zone · {data.timezone||"UTC"}</small><small>Older Cink-generated archives are removed after a successful backup.</small>
 <Button alignSelf="start" type="submit">Save backup settings</Button></Stack></Box></form>
 <Box borderWidth="1px" rounded="lg" p="4"><Stack gap="3"><FlexFields><Text fontWeight="bold">Recovery archives</Text><Button variant="outline" onClick={()=>void load()}>Refresh</Button><Button className="settings-backup-primary" onClick={()=>execute("Create recovery archive",async()=>{await apiRequest("settings/backups/run","POST",credentials());await load();setMessage("Backup created.")})}>Back up now</Button></FlexFields>
 {data.last&&<Text>Last attempt · {stamp(data.last.time)} · {data.last.status}</Text>}
 {(data.archives||[]).map((a:Data)=><FlexFields key={a.name}><Box flex="1"><Text>{a.name}</Text><small>{stamp(a.time)} · {formatArchiveSize(a.size)}</small></Box><Button variant="outline" onClick={()=>execute("Download recovery archive",()=>download("settings/backups/download?name="+encodeURIComponent(a.name),a.name))}>Download</Button></FlexFields>)}
 {!data.archives?.length&&<Box borderWidth="1px" borderStyle="dashed" rounded="lg" p="4" textAlign="center"><Text fontWeight="bold">No recovery archives yet</Text><Text>Create an archive now or enable an automatic schedule above.</Text></Box>}
 </Stack></Box></>}
 {recoveryOnly&&<>
 <Text>Export the database and its encryption key together. The archive contains the key in plain text. Store it securely and separately from the server.</Text>
 <FlexFields><Button onClick={archive}>Download recovery archive</Button><Button variant="outline" onClick={database}>Download database only</Button></FlexFields>
 <Box borderWidth="1px" rounded="lg" p="4"><Stack gap="3"><Text fontWeight="bold">Restore a fresh installation</Text>
 <Text>Extract the archive, select its SQLite backup and enter the key from credential-key.txt.</Text>
 <Box className="settings-restore-warning"><Text fontWeight="bold">Use your old login after restoring</Text><Text>The backup contains your original username, password and MFA settings. Restoring signs you out and replaces the new installation's login. Next time, enter the username and password from the backup, and use its authenticator or recovery code if asked.</Text></Box>
 <Button alignSelf="start" variant="outline" onClick={()=>ask("Restore database backup",restore,true)}>Restore backup</Button></Stack></Box></>}
 {pending&&<dialog className="settings-recovery-dialog" ref={modal} onCancel={close}>
 <header className="settings-recovery-dialog-header"><Text fontSize="xl" fontWeight="bold">{restoreConfirmed?"Restore this backup?":pending.title}</Text>
 <Button variant="outline" size="sm" aria-label="Close dialog" onClick={close}><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg></Button></header>
 <form onSubmit={async e=>{e.preventDefault();if(pending.restore&&!restoreConfirmed){const f=current.current.file;if(!f||!current.current.key){setMessage("Choose a SQLite backup and enter its credential key.");return}if(f.size>64*1024*1024){setMessage("Backup exceeds 64 MiB.");return}setMessage("");setRestoreConfirmed(true);return}try{await pending.action();close()}catch(err){setMessage((err as Error).message)}}}><Stack gap="3" className="settings-recovery-dialog-body">
 {restoreConfirmed?<Text>Your current account will be replaced and you will be signed out. Make sure you know the backup account username, password and MFA method.</Text>:pending.restore&&<><Text>Only use this on a fresh installation.</Text>
 <Box className="settings-restore-warning" role="note"><Text fontWeight="bold">Keep the backup account credentials ready</Text><Text>The username, password and MFA settings from the backup will replace your current account. You will be signed out and must use the backup account to sign in again.</Text></Box>
 <label>SQLite backup<input type="file" accept=".sqlite3,.sqlite,.db" required onChange={e=>setFile(e.target.files?.[0]||null)}/></label>
 <label>Credential key<Input type="password" autoComplete="off" value={key} onChange={e=>setKey(e.target.value)} required/></label></>}
 {!pending.restore&&<Text>{pending.title==="Confirm backup settings"?"Save these backup settings.":pending.title==="Create recovery archive"?"Create an archive containing the credential key.":"Download a backup file."}</Text>}
 {critical&&!restoreConfirmed&&<>{!pending.restore&&<Text>Confirm your identity to continue.</Text>}<label>Current password<Input type="password" autoComplete="current-password" value={password} onChange={e=>setPassword(e.target.value)} required/></label>{mfa&&<label>Authenticator or recovery code<Input required value={code} onChange={e=>setCode(e.target.value)} autoComplete="one-time-code"/></label>}</>}
 {message&&<Text role="alert">{message}</Text>}
 <footer className="settings-recovery-dialog-footer"><Button type="button" variant="outline" onClick={()=>restoreConfirmed?setRestoreConfirmed(false):close()}>Cancel</Button><Button type="submit" className="settings-recovery-primary">{pending.restore?"Restore backup":pending.title==="Confirm backup settings"?"Save settings":pending.title==="Create recovery archive"?"Create backup":"Download"}</Button></footer>
 </Stack></form></dialog>}
 </Stack>;
}
function FlexFields({children}:{children:React.ReactNode}) {return <Box display="flex" alignItems="center" flexWrap="wrap" gap="3">{children}</Box>}

function formatArchiveSize(size:number) {
 const units=["B","KiB","MiB","GiB"];let i=0;
 while(size>=1024&&i<units.length-1){size/=1024;i++}
 return size.toFixed(i?1:0)+" "+units[i];
}
