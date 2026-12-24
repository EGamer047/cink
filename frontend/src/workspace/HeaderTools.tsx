import {useEffect,useRef,useState} from "react";
import {Onboarding} from "../onboarding/Onboarding";
import {NotificationHistory} from "../notifications";
import {ProfileAvatar} from "../settings/AvatarControls";
import {setThemePreference} from "../theme";
import {arrowFocus} from "./useKeyboardShortcuts";

const paths:Record<string,string>={
 tools:"M5 12h.01M12 12h.01M19 12h.01",
 down:"M6 9l6 6 6-6",search:"M17 10a7 7 0 1 1-14 0 7 7 0 0 1 14 0m-2 5 6 6",
 theme:"M21 14A10 10 0 0 1 10 3a9.5 9.5 0 0 0 11 11",
 sun:"M17 12a5 5 0 1 1-10 0 5 5 0 0 1 10 0M12 1v2m0 18v2M1 12h2m18 0h2M4 4l2 2m12 12 2 2M4 20l2-2M18 6l2-2",
 profile:"M16 8a4 4 0 1 1-8 0 4 4 0 0 1 8 0M4 21c0-8 16-8 16 0",
 logout:"M10 4H4v16h6m5-12 4 4-4 4m-7-4h11",
 keys:"M2 6h20v12H2zM5 9h1m3 0h1m3 0h1m3 0h2M5 12h1m3 0h1m3 0h1m3 0h2M8 15h8"
};
function Icon({name}:{name:string}){return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{name==="tools"?<g fill="currentColor" stroke="none"><circle cx="5" cy="12" r="1.6"/><circle cx="12" cy="12" r="1.6"/><circle cx="19" cy="12" r="1.6"/></g>:<path d={paths[name]}/>}</svg>}
export function HeaderTools({page,username,role,automaticEnabled,enabledPages,theme,avatar,onConfigure,searchBinding}:{page:string;username?:string;role?:string;automaticEnabled:boolean;enabledPages:string[];theme:string;avatar:{png?:string;seed?:string}|null;onConfigure:()=>void;searchBinding:string}){
 const [open,setOpen]=useState(false);
 const wrap=useRef<HTMLDivElement>(null),trigger=useRef<HTMLButtonElement>(null),first=useRef<HTMLButtonElement>(null);
 function close(){setOpen(false);trigger.current?.focus()}
 useEffect(()=>{
  if(!open)return;
  first.current?.focus();
  const outside=(e:PointerEvent)=>{if(!wrap.current?.contains(e.target as Node))setOpen(false)};
  const escape=(e:KeyboardEvent)=>{if(e.key==="Escape"&&!wrap.current?.querySelector(".header-tools-menu [aria-expanded=true]")){setOpen(false);trigger.current?.focus()}};
  document.addEventListener("pointerdown",outside);document.addEventListener("keydown",escape);
  return()=>{document.removeEventListener("pointerdown",outside);document.removeEventListener("keydown",escape)};
 },[open]);
 const search=()=>{close();window.dispatchEvent(new Event("cink-open-search"))};
 return <div className="header-tools" ref={wrap} onBlur={e=>{if(e.relatedTarget&&!e.currentTarget.contains(e.relatedTarget as Node))setOpen(false)}}>
  <button type="button" ref={trigger} className="header-tools-trigger" data-tour="workspace-tools" aria-label="Workspace tools" aria-expanded={open} aria-controls="workspace-tools-menu" onClick={()=>open?close():setOpen(true)}><Icon name="tools"/><Icon name="down"/></button>
  <div id="workspace-tools-menu" className="header-tools-menu" hidden={!open} role="group" aria-label="Workspace tools"
   onKeyDown={e=>arrowFocus(e,":scope > button, :scope > .cink-tour-help > button, :scope > .notice-anchor > button")}>
   <button ref={first} type="button" aria-label="Global search" className="header-tool-item" onClick={search}><Icon name="search"/><span className="tool-label">Global search</span>{searchBinding&&<kbd className="tool-key">{searchBinding}</kbd>}</button>
   <Onboarding page={page} username={username} role={role} automaticEnabled={automaticEnabled} menuItem onMenuOpen={()=>setOpen(false)} onMenuReturn={()=>trigger.current?.focus()}/>
   <NotificationHistory menuItem onMenuOpen={()=>setOpen(false)} onMenuReturn={()=>trigger.current?.focus()}/>
   <button type="button" data-shortcut="theme-switch" className="header-tool-item" onClick={()=>{setThemePreference(theme==="dark"?"light":"dark");close()}}><Icon name={theme==="dark"?"sun":"theme"}/><span>Switch theme</span></button>
   <div className="tool-separator"/>
   <button type="button" className="header-tool-item shortcut-config-action" onClick={()=>{close();onConfigure()}}><Icon name="keys"/><span>Configure shortcuts</span></button>
   <button id="profile-button" type="button" className="header-tool-item" onClick={()=>location.assign(enabledPages.includes("settings")?"/ui/settings#profile":"/?ui=legacy#settings/profile")}><span className="tool-avatar"><ProfileAvatar avatar={avatar} username={username}/></span><span>User profile</span></button>
   <button type="button" className="header-tool-item" onClick={()=>{close();window.dispatchEvent(new Event("cink-signout"))}}><Icon name="logout"/><span>Sign out</span></button>
  </div>
 </div>
}
