/* eslint-disable @typescript-eslint/no-explicit-any -- Legacy API payloads contain heterogeneous fields. */
import { useEffect, useLayoutEffect, useState, useRef } from "react";
import { Box, Button, Heading, Input, Stack, Text, Flex } from "@chakra-ui/react";
import { apiRequest } from "../api";
import {useWorkspaceSession} from "../sessionContext";
import {settingsTabsForRole} from "../access";
import {arrowFocus} from "../workspace/useKeyboardShortcuts";
import { ThemeControls } from "./ThemeControls";
import { RecoveryControls } from "./RecoveryControls";
import { Changelog } from "./Changelog";
import { AppDetails } from "./AppDetails";
import { Logs } from "./Logs";
import { PerformancePanel } from "./PerformancePanel";
import "./settings-parity.css";
import "./settings-annotations.css";
import { GeneralControls } from "./GeneralControls";
import { NotificationControls } from "./NotificationControls";
import { AvatarControls } from "./AvatarControls";
import { ProfileSecurity } from "./ProfileSecurity";
import { matchesSettings, searchableSettingsText } from "./settingsSearch";
import {mergeSettingsPatches, subscribeSettingsPatch, type SettingsPatch, type VersionedSettingsPatches} from "./settingsChanges";
import { SettingsSectionActivity } from "./sectionActivity";

type Data = Record<string, any>;
export function SettingsPage({section}:{section?:string} = {}) {
 const currentSession=useWorkspaceSession();
 const restricted=currentSession?.role!=="admin";
 const initialTab=()=>({general:"General",profile:"Profile",security:"Profile",notifications:"Notifications",logs:"Logs",theme:"Theme",backups:"Backups","app-details":"App details",changelog:"Changelog",all:"All settings"} as Record<string,string>)[location.hash.slice(1)]||"All settings";
 const restrictedTab=()=>initialTab()==="Theme"?"Theme":"Profile";
 const [tab,setTab]=useState(()=>restricted?restrictedTab():section||initialTab()),[search,setSearch]=useState(""),[data,setData]=useState<Data>({}),[session,setSession]=useState<Data>(currentSession||{}),[error,setError]=useState("");
 const patchVersion=useRef(0),requestVersion=useRef(0);
 const patches=useRef<VersionedSettingsPatches>(new Map());
 const [releaseNotice,setReleaseNotice]=useState<{version:string;unread:boolean}|null>(null);
 useEffect(()=>{if(!section&&!restricted)void apiRequest<{version:string;unread:boolean}>("changelog").then(setReleaseNotice).catch(()=>{})},[section,restricted]);
 useEffect(()=>{if(!section&&tab==="Changelog"&&releaseNotice?.unread){void apiRequest("changelog/seen","POST",{version:releaseNotice.version}).then(()=>setReleaseNotice(n=>n?{...n,unread:false}:n)).catch(e=>setError(e.message))}},[tab,releaseNotice,section]);
 const panelRef=useRef<HTMLElement>(null),[matches,setMatches]=useState(0);
 useEffect(()=>{
  if(section||tab!=="All settings"||!panelRef.current)return;
  const panel=panelRef.current,query=search.trim(),terms=query.toLocaleLowerCase().split(/\s+/).filter(Boolean);
  const update=()=>{
   let count=0;const ranges:Range[]=[];
   for(const group of panel.querySelectorAll<HTMLElement>(":scope > .settings-groups > .settings-group")){
    const visible=matchesSettings(searchableSettingsText(group),query);
    group.hidden=!visible;if(visible){count++;if(query)group.setAttribute("open","")}
    group.querySelectorAll(".setting-match-field").forEach(el=>el.classList.remove("setting-match-field"));
    if(!query||!visible)continue;
    const walker=document.createTreeWalker(group,NodeFilter.SHOW_TEXT,{acceptNode:n=>n.parentElement?.closest("select,option,textarea,script,style,#log-entries,#resource-panel,#sync-usage")?NodeFilter.FILTER_REJECT:NodeFilter.FILTER_ACCEPT});
    for(let node=walker.nextNode();node;node=walker.nextNode()){
     const text=node.textContent||"",lower=text.toLocaleLowerCase();
     for(const term of terms){let at=lower.indexOf(term);while(at>=0){const range=new Range();range.setStart(node,at);range.setEnd(node,at+term.length);ranges.push(range);node.parentElement?.closest("label,button")?.classList.add("setting-match-field");at=lower.indexOf(term,at+term.length)}}
    }
   }
   if(typeof CSS!=="undefined"&&"highlights" in CSS&&typeof Highlight!=="undefined")CSS.highlights.set("settings-match",new Highlight(...ranges));
   setMatches(count);
  };
  update();const observer=new MutationObserver(update);observer.observe(panel,{subtree:true,childList:true,characterData:true});
  return()=>{observer.disconnect();if(typeof CSS!=="undefined"&&"highlights" in CSS)CSS.highlights.delete("settings-match");panel.querySelectorAll(".setting-match-field").forEach(el=>el.classList.remove("setting-match-field"))};
 },[search,tab,section]);

 const tabs=settingsTabsForRole(currentSession?.role);
 useLayoutEffect(()=>{
  if(!section)window.scrollTo({top:0,left:0,behavior:"auto"});
 },[tab,section]);
 function selectTab(tab:string) {
  if(restricted&&!["Profile","Theme"].includes(tab))return;
  setTab(tab);
  const slug=tab.toLowerCase().replaceAll(" ","-");
  if(location.hash!=="#"+slug)history.pushState(null,"","#"+slug);
 }
 useEffect(()=>{
  const restore=()=>{if(!section)setTab(restricted?restrictedTab():initialTab())};
  window.addEventListener("popstate",restore);window.addEventListener("hashchange",restore);
  return()=>{window.removeEventListener("popstate",restore);window.removeEventListener("hashchange",restore)};
 },[restricted,section]);
 const reload=()=>{
  const version=patchVersion.current,request=++requestVersion.current;
  return Promise.all([apiRequest<Data>("settings"),apiRequest<Data>("auth/session")]).then(([d,s])=>{
   if(request!==requestVersion.current)return;
   setData(mergeSettingsPatches(d,patches.current,version));setSession(s);setError("");
  }).catch(e=>{if(request===requestVersion.current)setError(e.message)});
 };
 useEffect(()=>subscribeSettingsPatch(window,patch=>{
  const version=++patchVersion.current;
  for(const [key,value] of Object.entries(patch))patches.current.set(key as keyof SettingsPatch,{version,value});
  setData(d=>({...d,...patch}));
 }),[]);
 useEffect(()=>{void reload();return()=>{requestVersion.current++}},[]);
 if(data.critical_verification===undefined&& !restricted) return <Box role={error?"alert":"status"}>{error||"Loading settings…"}</Box>;
 return <Stack gap="4" className="react-settings-layout" display="flex" width="full" align="stretch">{!section&&<div data-tour="settings-nav" className="settings-sticky-nav">{!restricted&&<Box className="settings-search-field" data-tour="settings-search"><label>Search settings<Input type="search" aria-label="Search visible settings" placeholder="Search settings…" value={search} onChange={e=>{setSearch(e.target.value);if(e.target.value.trim()&&tab!=="All settings")selectTab("All settings")}}/></label><small role="status">{search.trim()?matches+" matching section"+(matches===1?"":"s"):""}</small></Box>}
 <Box className="react-settings-mobile" data-tour="settings-mobile-tabs"><label>Settings section <select data-tour={!restricted?"settings-all-mobile":undefined} aria-label="Settings section" value={tab} onChange={e=>selectTab(e.target.value)}>{tabs.map(t=><option key={t} value={t}>{t==="Profile"?"User Profile":t==="All settings"?"All Settings":t==="Changelog"&&releaseNotice?.unread?"Changelog (New)":t}</option>)}</select></label></Box>
 <Flex className="react-settings-tabs" onKeyDown={e=>arrowFocus(e,"button")} data-tour="settings-tabs" wrap="wrap" gap="2">{tabs.map(t=><Button key={t} data-tour={t==="All settings"?"settings-all":undefined} aria-current={t===tab?"page":undefined} variant={t===tab?"solid":"outline"} onClick={()=>selectTab(t)}>{t==="Profile"?"User Profile":t==="All settings"?"All Settings":t}{t==="Changelog"&&releaseNotice?.unread&&<span className="settings-new-badge">New</span>}</Button>)}</Flex>
 </div>}
 {error&&<Text role="alert" color="fg.error">{error}</Text>}
 {tab==="All settings" ? <article data-tour="settings-panel" ref={panelRef} id="settings-panel" className="settings-panel all-settings"><h2>All Settings</h2><Stack className="settings-groups" gap="0">
 {tabs.filter(t=>t!=="All settings"&&t!=="Changelog").map(t=><details key={t} className="settings-group" open>
 <summary style={{cursor:"pointer",padding:"12px",fontWeight:600}}>{t==="Profile"?"User Profile":t}</summary>
 <LazySection section={t}/>
 </details>)}</Stack>{!!search.trim()&&!matches&&<p>No matching settings found.</p>}</article> :  <Box data-tour="settings-panel" id={section?undefined:"settings-panel"} className={"settings-panel "+(section?"nested-settings-panel":"")}><Stack gap="3">{!section&&tab!=="Theme"&&<Heading size="lg">{tab==="Profile"?"User Profile":tab}</Heading>}
 {tab==="General"&&<GeneralControls data={data} mfa={!!session.mfa_enabled}/>}
 {tab==="Profile"&&<div className="profile-intro"><Text className="info-note">Manage your Cink Stor account and sign-in security.</Text>
  <span className="profile-role">Role · {({admin:"Admin user",network:"Network user",general:"General user"} as Record<string,string>)[currentSession?.role||""]||"Unknown"}</span></div>}
 {tab==="Profile"&&<AvatarControls username={session.username} avatar={data.avatar||null} onSaved={()=>void reload()}/>}
 {tab==="Profile"&&<ProfileSecurity session={session} onSaved={()=>void reload()}/>}
 {tab==="Notifications"&&<NotificationControls data={data} onSaved={()=>void reload()}/>}
 {tab==="Logs"&&<><Logs/>{!restricted&&<PerformancePanel/>}</>}
 {tab==="App details"&&<AppDetails/>}
 {tab==="Changelog"&&<Changelog/>}
 {tab==="Theme"&&<ThemeControls hideHeading={!!section}/>}
 {tab==="Backups"&&<RecoveryControls mfa={!!session.mfa_enabled} clock={data} critical={data.critical_verification??true} onSaved={()=>void reload()}/>}

 </Stack></Box>}</Stack>;
}

function LazySection({section}:{section:string}) {
 const [active,setActive]=useState(false);
 const ref=useRef<HTMLDivElement>(null);
 useEffect(()=>{
  const details=ref.current?.closest("details");
  if(!details)return;
  const update=()=>setActive(details.open&&!details.hidden);
  update();
  details.addEventListener("toggle",update);
  const observer=new MutationObserver(update);
  observer.observe(details,{attributes:true,attributeFilter:["open","hidden"]});
  return()=>{details.removeEventListener("toggle",update);observer.disconnect()};
 },[]);
 return <div ref={ref} className="settings-subsection"><SettingsSectionActivity.Provider value={active}><SettingsPage section={section}/></SettingsSectionActivity.Provider></div>;
}


