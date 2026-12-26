import {ResourceAccessSetting} from "./ResourceAccessSetting";
import {notify} from "../notifications";
import {PasswordField,Switch} from "./SettingFields";
import "./controls-parity.css";
/* eslint-disable @typescript-eslint/no-explicit-any -- Settings API response */
import {useEffect,useState,useRef} from "react";
import {Button,Box,Text,Stack} from "@chakra-ui/react";
import {apiRequest} from "../api";
import {waitForOperation} from "../files/sourceRequest";
import {publishSettingsPatch} from "./settingsChanges";
export function GeneralControls({data,mfa=false}:{data:Record<string,any>;mfa?:boolean}) {
 const [form,setForm]=useState(data),[error,setError]=useState(""),[usage,setUsage]=useState<{bytes:number;files:number;runs:number}|null>(null);
 useEffect(()=>setForm(f=>({...f,timezone:data.timezone,idle_minutes:data.idle_minutes,clock_hours:data.clock_hours,clock_date:data.clock_date,dashboard_show_manual:data.dashboard_show_manual})),[data.timezone,data.idle_minutes,data.clock_hours,data.clock_date,data.dashboard_show_manual]);
 useEffect(()=>{void apiRequest<{bytes:number;files:number;runs:number}>("settings/usage").then(setUsage).catch(e=>setError(e.message))},[]);
 const [pending,setPending]=useState<boolean|null>(null);
 const set=(k:string,v:unknown)=>setForm(f=>({...f,[k]:v}));
 const zones=Array.from(new Set([form.timezone||"UTC","UTC",...(Intl.supportedValuesOf?.("timeZone")||["Asia/Colombo","Europe/London","America/New_York"])])).sort();
 const dates=[["short","Localized short"],["long","Localized long"],["iso","YYYY-MM-DD · 2026-12-20"],["dmy","DD/MM/YYYY · 20/12/2026"],["mdy","MM/DD/YYYY · 12/20/2026"],["dmy-dash","DD-MM-YYYY · 20-12-2026"],["day-month","20 Dec 2026"],["month-day","Dec 20, 2026"]];
 async function save(){try{const changes={timezone:form.timezone,idle_minutes:Number(form.idle_minutes),clock_hours:form.clock_hours,clock_date:form.clock_date,dashboard_show_manual:!!form.dashboard_show_manual};await waitForOperation(()=>apiRequest("settings/general","PUT",changes));publishSettingsPatch(window,changes);window.dispatchEvent(new Event("cink-settings-change"));setError("");notify("General settings saved.")}catch(e){setError((e as Error).message)}}
 return <Stack className="general-controls" gap="4">
 <form className="settings-form" onSubmit={e=>{e.preventDefault();void save()}}><Stack gap="3">
 <label>Application time zone<select aria-label="Application time zone" value={form.timezone||"UTC"} onChange={e=>set("timezone",e.target.value)}>{zones.map(z=><option key={z} value={z}>{z.replaceAll("_"," ")}</option>)}</select></label>
 <small className="info-note">Scheduled jobs and activity use this time zone.</small>
 <label>Automatic sign out<select aria-label="Automatic sign out" value={form.idle_minutes??5} onChange={e=>set("idle_minutes",Number(e.target.value))}>{Array.from(new Set([0,1,5,10,15,30,60,Number(form.idle_minutes??5)])).sort((a,b)=>a-b).map(n=><option key={n} value={n}>{n?n+" minutes":"Never"}</option>)}</select></label>
 <small className="info-note">Background syncs continue after sign out.</small>
 <fieldset className="segmented-setting"><legend>Clock time format</legend>{["12","24"].map(v=><label key={v}><input type="radio" name="clock_hours" checked={(form.clock_hours||"24")===v} onChange={()=>set("clock_hours",v)}/><span>{v}-hour</span></label>)}</fieldset>
 <label>Clock date format<select aria-label="Clock date format" value={form.clock_date||"short"} onChange={e=>set("clock_date",e.target.value)}>{dates.map(([v,l])=><option key={v} value={v}>{l}</option>)}</select></label>
 <Switch checked={!!form.dashboard_show_manual} onChange={v=>set("dashboard_show_manual",v)}>Show manual sync jobs on the dashboard</Switch>
 <small className="info-note">When enabled, the Schedules card becomes Sync Jobs and includes manual jobs.</small>
 <Button className="primary" type="submit" alignSelf="start">Save general settings</Button></Stack></form>
 <ResourceAccessSetting enabled={!!data.resource_access_enabled} strict={!!data.strict_resource_access}/>
 <Box className="box controls-box"><Text fontWeight="bold">Critical-action verification</Text><Switch checked={data.critical_verification!==false} onChange={setPending}>Require verification for critical actions</Switch><small className="warning-note">When enabled, creating or downloading backups, saving backup settings, and setting up or changing the backup password require your Cink Stor login password and an MFA code if configured. Restoring a backup and changing this setting always require verification.</small></Box>
 <Box className="box controls-box"><Text fontWeight="bold">Lifetime sync usage</Text><small className="info-note">Across all sync jobs. Transfer size includes partial transfers.</small>{usage?<div className="usage-grid">{[["Data transferred",formatBytes(usage.bytes),"blue"],["Files copied",String(usage.files),"purple"],["Sync runs",String(usage.runs),"mint"]].map(([label,value,color],i)=><div className="metric-card" key={label} style={{"--metric-color":"var(--"+color+")"} as React.CSSProperties}><div className="metric-title">{label}</div><div className="metric-value"><span className="metric-icon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" aria-hidden="true"><path d={["M12 3v12m-5-5 5 5 5-5M4 17v4h16v-4","M6 3h8l4 4v14H6zM14 3v5h4","M21 10a9 9 0 0 0-16-4L3 9m0-6v6h6M3 14a9 9 0 0 0 16 4l2-3m0 6v-6h-6"][i]}/></svg></span><strong>{value}</strong></div></div>)}</div>:<Text>Loading usage statistics</Text>}</Box>
 {pending!==null&&<CriticalDialog enabled={pending} mfa={mfa} onClose={()=>setPending(null)} onConfirm={async(password,code)=>{const result=await waitForOperation(()=>apiRequest<{enabled:boolean}>("settings/critical-verification","PUT",{enabled:pending,password,code}));publishSettingsPatch(window,{critical_verification:result.enabled});setPending(null)}}/>}
 {error&&<Text role="alert">{error}</Text>}</Stack>
}

function formatBytes(bytes:number) {
 const units=["B","KiB","MiB","GiB","TiB"];let i=0;
 while(bytes>=1024&&i<units.length-1){bytes/=1024;i++}
 return bytes.toFixed(i?1:0)+" "+units[i];
}
function CriticalDialog({enabled,mfa,onClose,onConfirm}:{enabled:boolean;mfa:boolean;onClose:()=>void;onConfirm:(password:string,code:string)=>Promise<void>}) {
 const ref=useRef<HTMLDialogElement>(null);

 const [password,setPassword]=useState(""),[code,setCode]=useState(""),[error,setError]=useState("");
 useEffect(()=>{const d=ref.current;d?.showModal();return()=>d?.close()},[]);
 return <dialog aria-label={`${enabled?"Enable":"Disable"} critical-action verification`} ref={ref} onCancel={onClose} style={{width:"min(740px, 95vw)",maxWidth:740,margin:"auto",padding:24,borderRadius:12,background:"var(--cink-card)",color:"var(--cink-ink)"}}>
 <form onSubmit={async e=>{e.preventDefault();try{await onConfirm(password,code)}catch(err){setError((err as Error).message)}}}><Stack gap="3">
 <Box display="flex" justifyContent="space-between" alignItems="center"><Text fontWeight="bold">{enabled?"Enable":"Disable"} critical-action verification</Text><Button type="button" variant="outline" aria-label="Close dialog" onClick={onClose}><svg width="18" height="18" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2" fill="none" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg></Button></Box>
 <Text>{enabled?"Require your login password and MFA if configured for backup creation, downloads, settings and backup password setup and changes.":"Anyone with an active session could create or download backups and change the backup password with the current backup password. Restore still requires verification."}</Text>
 <Text>Confirm your identity to change this setting.</Text>
 <PasswordField label="Current password" value={password} set={setPassword}/>
 {mfa&&<label>Authenticator or recovery code<input autoComplete="one-time-code" required value={code} onChange={e=>setCode(e.target.value)}/></label>}
 {error&&<Text role="alert">{error}</Text>}
 <Box display="flex" justifyContent="flex-end" gap="2"><Button type="button" variant="outline" onClick={onClose}>Cancel</Button><Button type="submit">Confirm change</Button></Box>
 </Stack></form></dialog>
}
