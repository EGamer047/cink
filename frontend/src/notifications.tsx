import {displayDate,displayTimestamp} from "./dateFormat";
import {createPortal} from "react-dom";
import "./notifications.css";
import CloseIcon from "./CloseIcon";
import { useEffect, useRef, useState, type CSSProperties } from "react";
import { apiRequest } from "./api";
import { detectRunNotices, type ObservedRun, type RunStates } from "./runNotices";
import {noticeStorageKey, noticeUser} from "./noticeStorage";
import {useWorkspaceSession} from "./sessionContext";
type Notice={text:string;type:string;time:number;read:boolean};
function read():Notice[]{const key=noticeStorageKey("history",noticeUser());if(!key)return [];try{const v=JSON.parse(localStorage.getItem(key)||"[]");return Array.isArray(v)?v.filter(n=>n&&typeof n.text==="string"&&Number.isFinite(n.time)).slice(0,200):[];}catch{return [];}}
function save(n:Notice[]){const key=noticeStorageKey("history",noticeUser());if(!key)return;try{localStorage.setItem(key,JSON.stringify(n.slice(0,200)));}catch{/* Storage unavailable. */}window.dispatchEvent(new Event("cink-notices-changed"));}
export function notify(text:string,type="success"){if(noticeUser()===null)return;save([{text:text.slice(0,2000),type,time:Date.now(),read:false},...read()]);window.dispatchEvent(new CustomEvent("cink-toast",{detail:{text,type}}));}
const noticePaths:Record<string,string>={
 success:"M21 12a9 9 0 1 1-9-9 9 9 0 0 1 9 9M8 12l3 3 5-6",
 error:"M21 12a9 9 0 1 1-9-9 9 9 0 0 1 9 9M12 7v6m0 3v.1",
 warning:"M12 3 2 21h20L12 3zM12 9v5m0 3v.1",
 info:"M12 11v6m0-10v1M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0"
};
function noticeKind(type:string){return ["success","warning","error"].includes(type)?type:"info"}
function relative(time:number){const minutes=Math.max(0,Math.floor((Date.now()-time)/60000));return minutes<1?"Now":minutes<60?minutes+"m ago":minutes<1440?Math.floor(minutes/60)+"h ago":displayDate(new Date(time));}
function useRunNotifications(){
 const userId=useWorkspaceSession()?.user_id??null;
 useEffect(()=>{
  const keys={state:noticeStorageKey("observed",userId),delivery:noticeStorageKey("delivered",userId)};
  if(!keys.state||!keys.delivery)return;
  const stateKey:string=keys.state,deliveryKey:string=keys.delivery;
  let previous:RunStates|null=null,live=true,pending=false;
  try{const stored=sessionStorage.getItem(stateKey);if(stored)previous=JSON.parse(stored) as RunStates;}catch{/* Start with a fresh baseline. */}
  async function poll(){
   if(pending||!live||noticeUser()!==userId)return;
   pending=true;
   try{
    const runs=await apiRequest<ObservedRun[]>("runs");
    if(!live||noticeUser()!==userId||!Array.isArray(runs))return;
    const result=detectRunNotices(runs,previous);
    let delivered:string[]=[];
    try{delivered=JSON.parse(localStorage.getItem(deliveryKey)||"[]") as string[];}catch{/* No saved deliveries. */}
    const unseen=result.notices.filter(n=>!delivered.includes(n.id));
    let jobs:Array<{id:string;name:string}>=[];
    if(unseen.length){try{jobs=await apiRequest("jobs");}catch{/* Use the job ID if its name is unavailable. */}}
    if(!live||noticeUser()!==userId)return;
    // Re-read after the asynchronous request so other tabs can record delivery first.
    try{delivered=JSON.parse(localStorage.getItem(deliveryKey)||"[]") as string[];}catch{/* No saved deliveries. */}
    for(const n of unseen){
     if(delivered.includes(n.id))continue;
     delivered.push(n.id);
     localStorage.setItem(deliveryKey,JSON.stringify(delivered.slice(-200)));
     notify((jobs.find(j=>j.id===n.jobId)?.name||n.jobId)+" · "+n.message,n.type);
    }
    previous=result.states;sessionStorage.setItem(stateKey,JSON.stringify(previous));
   }catch{/* Retry on the next poll after a network or session failure. */}
   finally{pending=false;}
  }
  void poll();const timer=setInterval(()=>void poll(),8000);
  const focus=()=>void poll();window.addEventListener("focus",focus);
  return()=>{live=false;clearInterval(timer);window.removeEventListener("focus",focus)};
 },[userId]);
}
export function NotificationHistory({menuItem=false,onMenuOpen,onMenuReturn}:{menuItem?:boolean;onMenuOpen?:()=>void;onMenuReturn?:()=>void}){
 useRunNotifications();
 const [notices,setNotices]=useState<Notice[]>(read),[open,setOpen]=useState(false);
 const [menuPosition,setMenuPosition]=useState({top:70,left:12,maxHeight:500});
 const [toast,setToast]=useState<{text:string;type:string}|null>(null);
 const [leaving,setLeaving]=useState(false);
 useEffect(()=>{let timer:ReturnType<typeof setTimeout>;const receive=(e:Event)=>{setToast((e as CustomEvent).detail);setLeaving(false);clearTimeout(timer);timer=setTimeout(()=>{setLeaving(true);timer=setTimeout(()=>setToast(null),220)},6500)};window.addEventListener("cink-toast",receive);return()=>{clearTimeout(timer);window.removeEventListener("cink-toast",receive)}},[]);
 const wrap=useRef<HTMLDivElement>(null),button=useRef<HTMLButtonElement>(null);
 useEffect(()=>{const update=()=>setNotices(read());window.addEventListener("cink-notices-changed",update);window.addEventListener("storage",update);return()=>{window.removeEventListener("cink-notices-changed",update);window.removeEventListener("storage",update)}},[]);
 function closeNotices(restoreFocus=false){
  setOpen(false);
  if(restoreFocus){if(onMenuReturn)onMenuReturn();else button.current?.focus()}
 }
 const closeRef=useRef<HTMLButtonElement>(null);
 useEffect(()=>{
  if(!open)return;
  closeRef.current?.focus();
  const outside=(e:PointerEvent)=>{if(!wrap.current?.contains(e.target as Node)&&!(e.target as Element).closest("#notification-menu"))closeNotices()};
  const escape=(e:KeyboardEvent)=>{if(e.key==="Escape"){e.preventDefault();closeNotices(true)}};
  const resize=()=>closeNotices();
  document.addEventListener("pointerdown",outside);document.addEventListener("keydown",escape);window.addEventListener("resize",resize);
  return()=>{document.removeEventListener("pointerdown",outside);document.removeEventListener("keydown",escape);window.removeEventListener("resize",resize)}
 },[open]);
 const unread=notices.filter(n=>!n.read).length;
 return <div ref={wrap} className="notice-anchor">{toast&&createPortal(<div className={"toast-item "+toast.type+(leaving?" leaving":"")} role={toast.type==="error"?"alert":"status"}>
 <span className="toast-symbol"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={toast.type==="error"?"M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0M12 7v6m0 3v.1":toast.type==="warning"?"M12 11v6m0-10v1M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0":"M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0M8 12l3 3 5-6"}/></svg></span>
 <span>{toast.text}</span><button aria-label="Dismiss message" onClick={()=>setToast(null)}><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" aria-hidden="true"><path d="M5 5l14 14M5 19 19 5"/></svg></button>
 </div>,document.querySelector("dialog[open]")||document.body)}<button ref={button} data-shortcut="notifications" id="notification-button" type="button" aria-label={`Notification history, ${unread} unread`} title="Notifications" aria-expanded={open} aria-controls="notification-menu" onClick={()=>{if(open){closeNotices(true);return}const rect=(menuItem?wrap.current?.closest(".header-tools")?.querySelector(".header-tools-trigger"):button.current)?.getBoundingClientRect();const width=Math.min(420,window.innerWidth-24);const top=Math.max(12,Math.min((rect?.bottom||62)+10,window.innerHeight-120));setMenuPosition({top,left:Math.max(12,Math.min(window.innerWidth-width-12,(rect?.right||width+12)-width)),maxHeight:Math.max(100,window.innerHeight-top-12)});setOpen(true);onMenuOpen?.()}}>
 <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" aria-hidden="true"><path d="M18 8a6 6 0 0 0-12 0c0 7-3 8-3 10h18c0-2-3-3-3-10M9 21a3 3 0 0 0 6 0"/></svg>{menuItem&&<span>Notifications</span>}{!!unread&&<span className="notice-count">{unread>99?"99+":unread}</span>}</button>
 {open&&createPortal(<section id="notification-menu" className="notice-menu react-notice" style={{position:"fixed",top:menuPosition.top,left:menuPosition.left,right:"auto",maxHeight:menuPosition.maxHeight} as CSSProperties} aria-label="Notification history"><header><div><h2>Notifications</h2><small>Recent messages from Cink Stor</small></div><button ref={closeRef} aria-label="Close notifications" onClick={()=>closeNotices(true)}><CloseIcon/></button></header>
 <div className="notice-tools"><button disabled={!unread} onClick={()=>save(notices.map(n=>({...n,read:true})))}>Mark all read</button><button disabled={!notices.length} onClick={()=>{save([])}}>Clear history</button></div>
 <div className="notice-list">{notices.length?notices.map((n,i)=><article className={"notice-entry "+noticeKind(n.type)+(n.read?" is-read":" is-unread")} key={i}><span className="notice-kind-icon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round"><path d={noticePaths[noticeKind(n.type)]}/></svg></span><div className="notice-content"><div className="notice-heading"><b>{!n.read&&<span className="notice-unread-dot" aria-label="Unread"/>}{n.type==="error"?"Failed":n.type==="warning"?"Warning":n.type==="success"?"Success":"Information"}</b><time dateTime={new Date(n.time).toISOString()} title={displayTimestamp(new Date(n.time))}>{relative(n.time)}</time></div><p>{n.text}</p><span className="notice-read-state">{n.read?"Read":<button onClick={()=>save(notices.map((v,j)=>i===j?{...v,read:true}:v))}>Mark read</button>}</span></div><button className="notice-dismiss" aria-label={`Dismiss ${n.type==="error"?"Failed":n.type==="warning"?"Warning":n.type==="success"?"Success":"Information"} notification`} onClick={()=>{save(notices.filter((_,j)=>i!==j));closeRef.current?.focus()}}><CloseIcon/></button></article>):<p>No notifications yet.</p>}</div></section>,document.body)}</div>;
}
