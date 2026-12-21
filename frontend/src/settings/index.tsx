/* eslint-disable @typescript-eslint/no-explicit-any -- Legacy API payloads contain heterogeneous fields. */
import { useEffect, useState, type FormEvent } from "react";
import { Box, Button, Heading, Input, Stack, Text, Flex } from "@chakra-ui/react";
import { apiRequest } from "../api";
import { palettes, setPalettePreference, setThemePreference } from "../theme";
import { RecoveryControls, AccountControls } from "./RecoveryControls";
import { NoticeTypes } from "./NoticeTypes";
import { AppDetails } from "./AppDetails";
import { Logs } from "./Logs";
import { AvatarControls } from "./AvatarControls";

type Data = Record<string, any>;
export function SettingsPage() {
 const initialTab=()=>({general:"General",profile:"Profile",security:"Security",notifications:"Notifications",logs:"Logs",theme:"Theme",backups:"Backups","app-details":"App details"} as Record<string,string>)[location.hash.slice(1)]||"General";
 const [tab,setTab]=useState(initialTab),[search,setSearch]=useState(""),[data,setData]=useState<Data>({}),[session,setSession]=useState<Data>({}),[error,setError]=useState(""),[notice,setNotice]=useState(""),[form,setForm]=useState<Data>({}),[extra,setExtra]=useState<Data>({});
 const [themeRevision,setThemeRevision]=useState(0);
 const tabs=["General","Profile","Security","Notifications","Logs","Theme","Backups","App details"];
 function selectTab(tab:string) {
  setTab(tab);
  const slug=tab.toLowerCase().replaceAll(" ","-");
  if(location.hash!=="#"+slug)history.pushState(null,"","#"+slug);
 }
 useEffect(()=>{
  const restore=()=>setTab(initialTab());
  window.addEventListener("popstate",restore);window.addEventListener("hashchange",restore);
  return()=>{window.removeEventListener("popstate",restore);window.removeEventListener("hashchange",restore)};
 },[]);
 const reload=()=>Promise.all([apiRequest<Data>("settings"),apiRequest<Data>("auth/session")]).then(([d,s])=>{setData(d);setSession(s);setForm({...d,...d.profile});}).catch(e=>setError(e.message));
 useEffect(()=>{void reload()},[]);
 useEffect(()=>{setError("");setNotice("");setExtra({});if(tab==="Logs")void apiRequest<any[]>("logs").then(logs=>setExtra({logs})).catch(e=>setError(e.message));if(tab==="App details")void apiRequest<Data>("settings/details").then(setExtra).catch(e=>setError(e.message));if(tab==="Backups")void apiRequest<Data>("settings/backups").then(setExtra).catch(e=>setError(e.message));},[tab]);
 const change=(key:string,value:unknown)=>setForm(f=>({...f,[key]:value}));
 async function act(path:string,method:string,body:unknown) {try{setError("");const result=await apiRequest<Data>(path,method,body);setNotice("Saved.");await reload();return result;}catch(e){setError((e as Error).message);return null;}}
 const field=(key:string,label:string,type="text")=><Box key={key}><Text mb="1">{label}</Text><Input aria-label={label} type={type} value={form[key]??""} onChange={e=>change(key,e.target.value)}/></Box>;
 async function save(e:FormEvent){e.preventDefault();if(tab==="General")await act("settings/general","PUT",{timezone:form.timezone,idle_minutes:Number(form.idle_minutes),dashboard_show_manual:!!form.dashboard_show_manual,clock_hours:form.clock_hours,clock_date:form.clock_date});if(tab==="Profile")await act("settings/profile","PUT",{display_name:form.display_name,email:form.email});}
 return <Stack gap="4"><Heading>Settings</Heading><Input placeholder="Search settings" value={search} onChange={e=>setSearch(e.target.value)}/>
 <Flex wrap="wrap" gap="2">{tabs.filter(t=>t.toLowerCase().includes(search.toLowerCase())).map(t=><Button key={t} variant={t===tab?"solid":"outline"} onClick={()=>selectTab(t)}>{t}</Button>)}</Flex>
 {error&&<Text role="alert" color="fg.error">{error}</Text>}{notice&&<Text role="status">{notice}</Text>}
 <Box borderWidth="1px" rounded="lg" p="5"><Stack gap="3"><Heading size="lg">{tab}</Heading>
 {tab==="Profile"&&<AvatarControls avatar={data.avatar||null} onSaved={()=>void reload()}/>}
 {tab==="Notifications"&&data.notification_types&&<NoticeTypes initial={data.notification_types} onSaved={()=>void reload()}/>}
 {(tab==="General"||tab==="Profile")&&<Box as="form" onSubmit={save}><Stack gap="3">{tab==="General"?<>{field("timezone","Timezone")}{field("idle_minutes","Session timeout (minutes)","number")}<label><input type="checkbox" checked={!!form.dashboard_show_manual} onChange={e=>change("dashboard_show_manual",e.target.checked)}/> Show manual jobs on dashboard</label>{field("clock_hours","Clock hours")}{field("clock_date","Date format")}</>:<>{field("display_name","Display name")}{field("email","Email","email")}</>}<Button type="submit">Save</Button></Stack></Box>}
 {tab==="Security"&&<><Text>Signed in as {session.username}</Text><AccountControls username={session.username||""}/>{field("password","Current password","password")}{field("code","Verification code")}<Button onClick={async()=>{const r=await act("auth/mfa/setup","POST",{password:form.password});if(r)setExtra(r);change("password","")}}>Set up MFA</Button>{extra.qr&&<><img src={extra.qr} alt="Authenticator QR code" width="200"/>{field("mfaCode","Authenticator code")}<Button onClick={async()=>{const r=await act("auth/mfa/confirm","POST",{code:form.mfaCode});if(r)setExtra(r)}}>Confirm MFA</Button></>}{extra.recovery_codes&&<Text>Save these recovery codes securely: {extra.recovery_codes.join(" ")}</Text>}<Button colorPalette="red" variant="outline" onClick={()=>{if(confirm("Disable MFA?"))void act("auth/mfa/disable","POST",{password:form.password,code:form.code})}}>Disable MFA</Button><Button variant="outline" onClick={()=>void act("auth/devices/revoke","POST",{})}>Forget trusted devices</Button></>}
 {tab==="Notifications"&&Object.entries(data.notifications??{}).map(([provider,v]:[string,any])=><Box key={provider} borderWidth="1px" p="3"><Text fontWeight="bold">{provider}</Text><label><input type="checkbox" checked={!!(form[provider+"enabled"]??v.enabled)} onChange={e=>change(provider+"enabled",e.target.checked)}/> Enabled</label>{field(provider+"token","Token","password")}{field(provider+"target","Target")}{field(provider+"url","URL")}<Button onClick={()=>void act("settings/notifications/"+provider,"PUT",{enabled:form[provider+"enabled"]??v.enabled,token:form[provider+"token"]??"",target:form[provider+"target"]??v.target,url:form[provider+"url"]??v.url})}>Save</Button> <Button onClick={()=>void act("settings/notifications/"+provider+"/test","POST",{})}>Test</Button></Box>)}
 {tab==="Logs"&&<Logs/>}
 {tab==="App details"&&<AppDetails/>}
 {tab==="Theme"&&<>{localStorage.getItem("windows95-unlocked")==="yes"&&<Button onClick={()=>setThemePreference(localStorage.getItem("theme")==="windows95"?"dark":"windows95")}>Toggle Windows 95</Button>}{(["dark","light"] as const).map(mode=><Box key={mode}><Heading size="md">{mode} accent</Heading><Flex wrap="wrap" gap="2">{Object.entries(palettes).map(([name,color])=><Button key={name} borderColor={color} borderWidth="2px" variant={localStorage.getItem("palette-"+mode)===name?"solid":"outline"} onClick={()=>{setPalettePreference(mode,name);setThemeRevision(themeRevision+1)}}>{name}</Button>)}</Flex><label>Custom accent <input type="color" defaultValue={localStorage.getItem("custom-"+mode)||"#54dcba"} onChange={e=>{setPalettePreference(mode,"custom",e.target.value);setThemeRevision(themeRevision+1)}}/></label></Box>)}</>}
 {tab==="Backups"&&<RecoveryControls critical={data.critical_verification??true} onSaved={()=>void reload()}/>}
 <Button asChild variant="outline"><a href={"/?ui=legacy#settings/"+(({Security:"profile",Theme:"theme",Backups:"backups","App details":"app-details"} as Record<string,string>)[tab]||"general")}>Open legacy settings</a></Button>
 </Stack></Box></Stack>;
}

