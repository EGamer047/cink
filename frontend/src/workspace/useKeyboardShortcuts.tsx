import {useEffect,useRef,useState,type KeyboardEvent as ReactKeyboardEvent} from "react";
import {apiRequest} from "../api";
import {notify} from "../notifications";
import {requestPageAction} from "../pageActions";
import {navigateWorkspace,finishShortcutNavigation} from "../workspaceNavigation";
import {setThemePreference} from "../theme";
import {defaultShortcuts,extraActions,shortcutActions,keyStroke,modifierTaps,heldCombinations,ShortcutDialog,type ShortcutMap} from "./shortcuts";

function runTarget(target:string,focus=false) {
 if(target==="theme-switch"){
  setThemePreference(localStorage.getItem("theme")==="dark"?"light":"dark");
  return;
 }
 if(target.startsWith("job-")){
  window.dispatchEvent(new CustomEvent("cink-job-shortcut",{detail:target.slice(4)}));
  return;
 }
 if(["file-rename","file-info","file-select-all","file-clear"].includes(target)){
  window.dispatchEvent(new CustomEvent("cink-file-shortcut",{detail:target.slice(5)}));
  return;
 }
 let tries=0;
 const attempt=()=>{
  const element=document.querySelector<HTMLElement>(`[data-shortcut="${target}"]`);
  if(element&&!element.hasAttribute("disabled")){
   if(focus)element.focus();else element.click();
  }else if(++tries<50)setTimeout(attempt,100);
  else notify("This action is unavailable here.","error");
 };
 attempt();
}

export function useKeyboardShortcuts({role,enabledPages,current,toggleSidebar}:{role?:string;enabledPages:string[];current:string;toggleSidebar:()=>void}) {
 const [bindings,setBindings]=useState<ShortcutMap>(defaultShortcuts),[dialog,setDialog]=useState(false);
 const [loaded,setLoaded]=useState(false);
 const [attempt,setAttempt]=useState(0);
 useEffect(()=>{
  if(loaded)window.dispatchEvent(new CustomEvent("cink-form-bindings",{detail:bindings}));
 },[loaded,bindings]);
 useEffect(()=>{
  if(!role)return;
  let live=true;
  void apiRequest<{shortcuts:ShortcutMap}>("preferences/shortcuts").then(r=>{if(live){setBindings(r.shortcuts);setLoaded(true)}})
   .catch(()=>{if(live)setLoaded(false)});
  return()=>{live=false};
 },[role,attempt]);
 const extraAllowed=extraActions.filter(a=>(!("admin" in a)||!a.admin||role==="admin")&&
  (role!=="general"||!["directories","sources"].includes(a.route||""))&&
  (role==="admin"||!["recovery","conflicts"].includes(a.id)));
 const allowed=["dashboard","sync","files","settings","search","shortcuts","sidebar","refresh","new_job","upload","new_folder",
  ...extraAllowed.map(a=>a.id),
  ...(role!=="general"?["directories","sources"]:[]),...(role==="admin"?["users"]:[])];
 const state=useRef({bindings,allowed,role,enabledPages,current,toggleSidebar,loaded});
 useEffect(()=>{
  if(!loaded||!role)return;
  const actions=shortcutActions.filter(a=>!a.id.startsWith("form_")&&allowed.includes(a.id)&&
   (a.id!=="new_job"||current==="sync")&&(!["upload","new_folder"].includes(a.id)||current==="files")&&
   (!("route" in a)||!a.route||a.route===current))
   .map(a=>({id:a.id,label:a.label,binding:bindings[a.id],context:"context" in a&&a.context}));
  window.dispatchEvent(new CustomEvent("cink-shortcut-helper-bindings",{detail:actions}));
  return()=>{window.dispatchEvent(new CustomEvent("cink-shortcut-helper-bindings",{detail:[]}))};
 },[bindings,loaded,role,current]);
 state.current={bindings,allowed,role,enabledPages,current,toggleSidebar,loaded};
 useEffect(()=>{
  if(!role)return;
  const url=new URL(location.href),id=url.searchParams.get("shortcut-action");
  const action=extraAllowed.find(a=>a.id===id);
  if(!action||!action.target)return;
  url.searchParams.delete("shortcut-action");history.replaceState(null,"",url);
  runTarget(action.target,"focus" in action&&action.focus);
  // The action is consumed once on arrival.
 },[role,current]);
 function open(){
  if(matchMedia("(max-width: 600px)").matches)return;
  if(!state.current.loaded){notify("Shortcut preferences could not be loaded. Please try again.","error");setAttempt(n=>n+1);return}
  setDialog(true);
 }
 useEffect(()=>{
  let sequence="",timer:ReturnType<typeof setTimeout>|undefined;
  function reset(){sequence="";if(timer)clearTimeout(timer)}
  const taps=modifierTaps();
  const held=heldCombinations();
  const handler=(e:KeyboardEvent,tap="")=>{
   const s=state.current;
   if(!s.role||!s.loaded||e.defaultPrevented||e.repeat||e.isComposing||e.getModifierState("AltGraph")||matchMedia("(max-width: 600px)").matches)return;
   const target=e.target as Element|null;
   let key=tap||keyStroke(e);if(!key)return;
   if(tap?.includes("+")&&!s.bindings.search?.startsWith(tap)&&!Object.values(s.bindings).includes(tap))key=keyStroke(e);
   if(document.querySelector("dialog[open],.driver-active")){reset();return}
   if(target?.closest("input,textarea,select,[contenteditable=true]")){
    const search=s.bindings.search;
    if(search&&/^(Ctrl|Alt|Shift|Meta) /.test(search)){
     const candidate=sequence?sequence+" "+key:key;
     if(search===candidate||search.startsWith(candidate+" ")){
      reset();
      if(search===candidate){e.preventDefault();window.dispatchEvent(new Event("cink-open-search"))}
      else {sequence=candidate;timer=setTimeout(reset,1000)}
      return;
     }
    }
    if(search&&((search.includes("+")&&key===search)||(["Ctrl+K","v k"].includes(search)&&["Ctrl+K","Meta+K","Ctrl+Shift+K","Meta+Shift+K"].includes(key)))){
     e.preventDefault();reset();window.dispatchEvent(new Event("cink-open-search"));
    }else reset();
    return;
   }
   // Page-specific actions are available only where their controls exist.
   const ids=s.allowed.filter(id=>!id.startsWith("form_")&&(id==="new_job"?s.current==="sync":id==="upload"||id==="new_folder"?s.current==="files":true));
   const entries=ids.map(id=>[id,s.bindings[id]] as const).filter(([,v])=>!!v);
   const matches=(candidate:string)=>entries.filter(([,v])=>v===candidate||v.startsWith(candidate+" "));
   let candidate=sequence?sequence+" "+key:key;
   let found=matches(candidate);
   if(!found.length&&sequence){reset();candidate=key;found=matches(candidate)}
   // Preserve the established platform search keys while the default is in use.
   if(!found.length&&!sequence&&["Ctrl+K","v k"].includes(s.bindings.search)&&["Ctrl+K","Meta+K","Ctrl+Shift+K","Meta+Shift+K"].includes(key)&&!matches(key).length){
    found=[["search",s.bindings.search]];candidate=s.bindings.search;
   }
   if(!found.length){reset();return}
   e.preventDefault();
   const exact=found.find(([,v])=>v===candidate);
   if(!exact){reset();sequence=candidate;timer=setTimeout(reset,1000);return}
   reset();
   const id=exact[0];
   const extra=extraActions.find(a=>a.id===id);
   if(extra){
    const route=extra.route;
    if("context" in extra&&extra.context&&s.current!==route){notify("Open the relevant workspace area and focus an item first.","error");return}
    if(!route||route===s.current){
     if("hash" in extra&&extra.hash){location.hash=extra.hash;window.dispatchEvent(new HashChangeEvent("hashchange"))}
     else if(extra.target)runTarget(extra.target,"focus" in extra&&extra.focus);
     return;
    }
    const query=extra.target?"?shortcut-action="+encodeURIComponent(id):"";
    const hash="hash" in extra&&extra.hash?"#"+extra.hash:"";
    navigateWorkspace(s.enabledPages.includes(route)||route==="users"?"/ui/"+route+query+hash:"/?ui=legacy"+(query?"&"+query.slice(1):"")+"#"+route+(hash?"/"+hash.slice(1):""));
    return;
   }
   if(["dashboard","sync","directories","sources","files","settings","users"].includes(id)){
    if(id===s.current)return;
    const hash=id==="settings"&&s.role!=="admin"?"#profile":"";
    navigateWorkspace(s.enabledPages.includes(id)||id==="users"?"/ui/"+id+hash:"/?ui=legacy#"+id+(hash?"/profile":""));
   }else if(id==="search")window.dispatchEvent(new Event("cink-open-search"));
   else if(id==="shortcuts")open();
   else if(id==="sidebar")s.toggleSidebar();
   else if(id==="new_job")requestPageAction("cink-new-sync");
   else if(id==="upload")requestPageAction("cink-file-upload");
   else if(id==="new_folder")requestPageAction("cink-file-new-folder");
   else if(id==="refresh")location.reload();
  };
  const down=(e:KeyboardEvent)=>{
   taps.down(e);const combo=held.down(e);
   if(combo.includes("+")&&combo!==keyStroke(e)){
    const steps=combo.split("+").map(k=>k.length===1?k.toLowerCase():k).join(" ");
    const values=Object.values(state.current.bindings);
    if(values.includes(combo)){handler(e,combo);return}
    if(values.includes(steps)){reset();handler(e,steps);return}
   }
   handler(e);
  };
  const up=(e:KeyboardEvent)=>{held.up(e);if(!held.has()&&!e.ctrlKey&&!e.altKey&&!e.shiftKey&&!e.metaKey)finishShortcutNavigation();const tap=taps.up(e);if(tap)handler(e,tap)};
  const blur=()=>{taps.reset();held.reset();reset();finishShortcutNavigation()};
  window.addEventListener("keydown",down);
  window.addEventListener("keyup",up);
  window.addEventListener("blur",blur);
  return()=>{window.removeEventListener("keydown",down);window.removeEventListener("keyup",up);window.removeEventListener("blur",blur);blur()};
 },[]);
 return {open,searchBinding:bindings.search,dialog:dialog?<ShortcutDialog bindings={bindings} allowed={allowed} onSave={setBindings} onClose={()=>setDialog(false)}/>:null};
}

export function arrowFocus(e:ReactKeyboardEvent<HTMLElement>,selector:string) {
 if(!["ArrowDown","ArrowUp","ArrowLeft","ArrowRight","Home","End"].includes(e.key))return;
 if((e.target as Element).closest("input,textarea,select"))return;
 const list=Array.from(e.currentTarget.querySelectorAll<HTMLElement>(selector)).filter(el=>!el.hasAttribute("disabled")&&el.getClientRects().length>0);
 if(!list.length)return;
 const index=list.indexOf(document.activeElement as HTMLElement);
 if(index<0)return;
 e.preventDefault();e.stopPropagation();
 const next=e.key==="Home"?0:e.key==="End"?list.length-1:(index+(e.key==="ArrowDown"||e.key==="ArrowRight"?1:-1)+list.length)%list.length;
 list[next].focus();
}
