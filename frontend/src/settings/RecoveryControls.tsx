import {RefreshButton} from "../RefreshButton";
import "./backup-settings.css";
/* eslint-disable @typescript-eslint/no-explicit-any -- Backup API returns heterogeneous settings. */
import { useEffect, useState, useRef } from "react";
import { Box, Button, Input, Stack, Text, NativeSelect } from "@chakra-ui/react";
import {stampRun} from "../workspace";
import { apiRequest } from "../api";
import {backupCredentialsValid, isLegacyBackup, promptForBackupAction, recoveryDownloadName} from "./backupFormat";
import {BackupPasswordControls} from "./BackupPasswordControls";
import {waitForOperation} from "../files/sourceRequest";

type Data = Record<string, any>;
export function RecoveryControls({critical=true,mfa=false,clock}:{critical?:boolean;onSaved?:()=>void;mfa?:boolean;clock?:{timezone?:string;clock_hours?:string;clock_date?:string}}) {
 const [data,setData]=useState<Data>({}),[form,setForm]=useState<Data>({}),[password,setPassword]=useState(""),[code,setCode]=useState(""),[key,setKey]=useState(""),[archivePassword,setArchivePassword]=useState(""),[file,setFile]=useState<File|null>(null),[message,setMessage]=useState("");
 const legacyBackup=!!file && isLegacyBackup(file.name);
 const load=()=>apiRequest<Data>("settings/backups").then(d=>{setData(d);setForm(d.settings||{})}).catch(e=>setMessage(e.message));
 useEffect(()=>{void load()},[]);
 const change=(k:string,v:unknown)=>setForm(f=>({...f,[k]:v}));

 const current=useRef({password,code,key,archivePassword,file});
 current.current={password,code,key,archivePassword,file};
 const credentials=()=>({password:current.current.password,code:current.current.code});
 async function download(path:string,name:string) {
  const response=await fetch("/api/"+path,{method:"POST",credentials:"same-origin",headers:{"Content-Type":"application/json","X-Cink-Request":"1"},body:JSON.stringify(credentials())});
  if(!response.ok)throw Error((await response.json().catch(()=>({}))).detail||"Download failed.");
  const url=URL.createObjectURL(await response.blob()),a=document.createElement("a");a.href=url;a.download=recoveryDownloadName(name,response.headers.get("Content-Disposition"));a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
 }
 async function restore() {
  const {file,key,archivePassword}=current.current;
  if(!file||!backupCredentialsValid(file.name,archivePassword,key))throw Error("Choose a backup and enter its original password or legacy credential key.");
  if(file.size>64*1024*1024)throw Error("Backup exceeds 64 MiB.");
  const bytes=new Uint8Array(await file.arrayBuffer());let binary="";
  for(let i=0;i<bytes.length;i+=8192)binary+=String.fromCharCode(...bytes.subarray(i,i+8192));
  await apiRequest("settings/restore","POST",{...credentials(),key,archive_password:archivePassword,backup:btoa(binary)});try{sessionStorage.setItem("cink-restore-signin","yes")}catch{/* storage unavailable */}location.reload();
 }
 const [pending,setPending]=useState<{title:string;action:()=>Promise<void>;restore?:boolean}|null>(null);
 const [working,setWorking]=useState(false);
 const [restoreConfirmed,setRestoreConfirmed]=useState(false);
 const needsVerification=critical || !!pending?.restore;
 const modal=useRef<HTMLDialogElement>(null);
 useEffect(()=>{if(pending&&!working&&!modal.current?.open)modal.current?.showModal()},[pending,working]);
 function close(){if(working)return;setRestoreConfirmed(false);setPending(null);setPassword("");setCode("");setKey("");setArchivePassword("");setFile(null)}
 async function perform(action:()=>Promise<void>){
  setWorking(true);setMessage("");
  try{await waitForOperation(action);setRestoreConfirmed(false);setPending(null);setPassword("");setCode("");setKey("");setArchivePassword("");setFile(null)}
  catch(err){setMessage((err as Error).message)}finally{setWorking(false)}
 }
 function backupNow(){
  const action=async()=>{await apiRequest("settings/backups/run","POST",credentials());await load();setMessage("Backup created.")};
  ask("Create recovery archive",action);
  if(!critical)void perform(action);
 }
 function ask(title:string,action:()=>Promise<void>,isRestore=false) {
  setMessage("");setPending({title,action,restore:isRestore});
 }
 function execute(title:string,action:()=>Promise<void>) {
  if(!promptForBackupAction(title,critical)) {
   setMessage("");
   void action().catch(err=>setMessage((err as Error).message));
   return;
  }
  ask(title,action);
 }
 const archive=()=>execute("Download recovery archive",()=>download("settings/recovery-export","cink-recovery.cink"));
 const stamp=(value:unknown)=>typeof value==="number"?stampRun(value,clock?.timezone||data.timezone||"UTC",clock?.clock_hours||"24",clock?.clock_date||"short"):String(value||"");
 return <Stack gap="4" className="cink-backup-layout">
 {message&&<Text role="status">{message}</Text>}
 {data.encryption_configured===false&&<Box role="alert" className="cink-backup-notice"><Text fontWeight="bold">Set up a backup password</Text><Text className="info-note">Create a dedicated password below to enable backups and restore. When restoring, you will also need the original archive password.</Text></Box>}
 <>
 <Text className="info-note">Schedule and manage encrypted recovery archives for your Cink Stor database and credential key.</Text>
 <Box className="cink-backup-card"><Stack gap="2" className="backup-card-content backup-location-content"><Text fontWeight="bold" as="h3">Backup location</Text><code>{data.directory||"Unavailable"}</code><Text className="info-note">Keep the backup password used when an archive was created. You will need it to restore the archive.</Text></Stack></Box>
 {typeof data.encryption_configured==="boolean"&&<BackupPasswordControls configured={data.encryption_configured} critical={critical} mfa={mfa} onSaved={load}/>}
 <Box className="cink-backup-card"><Stack gap="3" className="backup-card-content backup-database-content"><Text fontWeight="bold" as="h3">Database recovery</Text>
 <Text className="info-note">Export the database and its encryption key together, encrypted with your dedicated backup password.</Text>
 <FlexFields><Button disabled={data.encryption_configured!==true} onClick={archive}>Download recovery archive</Button></FlexFields>
 <Box className="settings-restore-warning" role="note"><Text fontWeight="bold">Use your old login after restoring</Text><Text>The backup contains your original username, password and MFA settings. Restoring signs you out and replaces the new installation's login.</Text></Box>
 <Text className="info-note">Select an encrypted .cink archive and enter the backup password used when it was created. Older SQLite backups require their credential key.</Text>
 <Button alignSelf="start" variant="outline" disabled={data.encryption_configured!==true} onClick={()=>ask("Restore database backup",restore,true)}>Restore backup</Button></Stack></Box>
 <form onSubmit={e=>{e.preventDefault();execute("Confirm backup settings",async()=>{await apiRequest("settings/backups","PUT",{...form,...credentials()});await load();setMessage("Backup settings saved.")})}}><Box className="cink-backup-card"><Stack gap="3" className="backup-card-content backup-schedule-content"><Text fontWeight="bold" as="h3">Automatic schedule</Text>
 <Text className="info-note">Choose when to create backups and how many to retain.</Text>
 <label><input type="checkbox" checked={!!form.enabled} onChange={e=>change("enabled",e.target.checked)}/> Enable automated backups</label>
 <Box className="settings-backup-fields"><label>Frequency<NativeSelect.Root><NativeSelect.Field value={form.frequency||"daily"} onChange={e=>change("frequency",e.target.value)}>{["daily","weekly","monthly"].map(v=><option key={v} value={v}>{v[0].toUpperCase()+v.slice(1)}</option>)}</NativeSelect.Field><NativeSelect.Indicator/></NativeSelect.Root></label>
 {form.frequency==="weekly"&&<label>Day of week<select value={form.weekday??0} onChange={e=>change("weekday",Number(e.target.value))}>{["Monday","Tuesday","Wednesday","Thursday","Friday","Saturday","Sunday"].map((v,i)=><option key={v} value={i}>{v}</option>)}</select></label>}
 {form.frequency==="monthly"&&<label>Day of month<Input type="number" required min={1} max={28} value={form.month_day??1} onChange={e=>change("month_day",Number(e.target.value))}/></label>}
 <label>Backup time<Input type="time" required value={form.time||"03:00"} onChange={e=>change("time",e.target.value)}/></label>
 <label>Archives to keep<Input type="number" required min={1} max={365} value={form.retention??7} onChange={e=>change("retention",Number(e.target.value))}/></label></Box>
 <small>Time zone · {data.timezone||"UTC"}</small><small className="info-note">Older Cink Stor-generated archives are removed after a successful backup.</small>
 <Button alignSelf="start" type="submit" disabled={data.encryption_configured!==true}>Save backup settings</Button></Stack></Box></form>
 <Box className="cink-backup-card"><Stack gap="3" className="backup-card-content backup-archives-content"><div className="backup-archives-header"><Text fontWeight="bold" as="h3">Recovery archives</Text><div className="backup-archive-actions"><RefreshButton onClick={()=>void load()}/><Button className="settings-backup-primary" aria-label="Back up now" title="Back up now" disabled={data.encryption_configured!==true||working} onClick={backupNow}><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 7h16v13H4zM3 4h18v3H3zM9 12h6m-3-3v6"/></svg></Button></div></div>
 {data.last&&<Text>Last attempt · {stamp(data.last.time)} · {data.last.status}</Text>}
 {(data.archives||[]).map((a:Data)=>{const legacy=String(a.name).endsWith(".zip");return <Box className="cink-backup-row" key={a.name}><div className="backup-archive-row-content"><Box flex="1" minWidth="0"><Text fontWeight="semibold">{a.name}</Text><small>{stamp(a.time)} · {formatArchiveSize(a.size)}</small>{legacy&&<Box className="cink-backup-notice" role="note"><Text fontWeight="bold">Legacy plaintext archive</Text><Text>The server copy contains an unencrypted credential key. {data.encryption_configured===false?"Set up a backup password to enable encrypted downloads.":"Downloads are encrypted."}</Text></Box>}</Box><Button variant="outline" disabled={data.encryption_configured!==true} onClick={()=>execute("Download recovery archive",()=>download("settings/backups/download?name="+encodeURIComponent(a.name),a.name))}>Download</Button></div></Box>})}
 {!data.archives?.length&&<Box borderWidth="1px" borderStyle="dashed" rounded="lg" p="4" textAlign="center"><Text fontWeight="bold">No recovery archives yet</Text><Text className="info-note">Create an archive now or enable an automatic schedule above.</Text></Box>}
 </Stack></Box></>
 {pending&&!working&&<dialog aria-label={restoreConfirmed?"Restore this backup?":pending.title} className="settings-recovery-dialog" ref={modal} onCancel={e=>{e.preventDefault();close()}}>
 <header className="settings-recovery-dialog-header"><Text fontSize="xl" fontWeight="bold">{restoreConfirmed?"Restore this backup?":pending.title}</Text>
 <Button variant="outline" size="sm" aria-label="Close dialog" onClick={close}><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg></Button></header>
 <form onSubmit={async e=>{e.preventDefault();if(working)return;if(pending.restore&&!restoreConfirmed){const f=current.current.file;if(!f||(legacyBackup?!key:!archivePassword)){setMessage("Choose a backup and enter its original password or legacy credential key.");return}if(f.size>64*1024*1024){setMessage("Backup exceeds 64 MiB.");return}setMessage("");setRestoreConfirmed(true);return}await perform(pending.action)}}><Stack gap="3" className="settings-recovery-dialog-body">
 {restoreConfirmed?<Text>Your current account will be replaced and you will be signed out. Make sure you know the backup account username, password and MFA method.</Text>:pending.restore&&<><Text>Only use this on a fresh installation.</Text>
 <Box className="settings-restore-warning" role="note"><Text fontWeight="bold">Keep the backup account credentials ready</Text><Text>The username, password and MFA settings from the backup will replace your current account. You will be signed out and must use the backup account to sign in again.</Text></Box>
 <label>Backup archive<input type="file" accept=".cink,.sqlite3,.sqlite,.db" required onChange={e=>{setFile(e.target.files?.[0]||null);setKey("");setArchivePassword("")}}/></label>
 {legacyBackup?<><Text className="info-note">Legacy SQLite backups require the original credential key.</Text><label>Credential key<Input type="password" autoComplete="off" value={key} onChange={e=>setKey(e.target.value)} required/></label></>:<label>Original backup password<Input type="password" autoComplete="off" value={archivePassword} onChange={e=>setArchivePassword(e.target.value)} required/></label>}</>}
 {!pending.restore&&<Text>{pending.title==="Confirm backup settings"?"Save these backup settings.":pending.title==="Create recovery archive"?"Create an encrypted recovery archive.":"Download a backup file."}</Text>}
 {needsVerification&&!restoreConfirmed&&<>{!pending.restore&&<Text>Confirm your identity to continue.</Text>}<label>Current password<Input type="password" autoComplete="current-password" value={password} onChange={e=>setPassword(e.target.value)} required/></label>{mfa&&<label>Authenticator or recovery code<Input required value={code} onChange={e=>setCode(e.target.value)} autoComplete="one-time-code"/></label>}</>}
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
