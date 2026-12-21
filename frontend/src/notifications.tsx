import { useEffect, useRef, useState } from "react";
import { Button, Stack, Text } from "@chakra-ui/react";
const key="cink-toast-history-v1";
type Notice={text:string;type:string;time:number;read:boolean};
function read():Notice[] {
 try {const value=JSON.parse(localStorage.getItem(key)||"[]");return Array.isArray(value)?value.filter(n=>typeof n.text==="string"&&Number.isFinite(n.time)).slice(0,200):[];}catch{return [];}
}
function save(notices:Notice[]) {
 localStorage.setItem(key,JSON.stringify(notices.slice(0,200)));
 window.dispatchEvent(new Event("cink-notices-changed"));
}
export function notify(text:string,type="success") {
 save([{text:text.slice(0,2000),type,time:Date.now(),read:false},...read()]);
}
export function NotificationHistory() {
 const [notices,setNotices]=useState<Notice[]>(read);
 const dialog=useRef<HTMLDialogElement>(null);
 useEffect(()=>{
  const update=()=>setNotices(read());
  window.addEventListener("cink-notices-changed",update);window.addEventListener("storage",update);
  return()=>{window.removeEventListener("cink-notices-changed",update);window.removeEventListener("storage",update)};
 },[]);
 return <><Button size="sm" variant="outline" onClick={()=>dialog.current?.showModal()}>Notifications {notices.some(n=>!n.read)?"•":""}</Button>
 <dialog ref={dialog} style={{background:"var(--cink-card)",color:"var(--cink-ink)",maxWidth:"min(90vw, 520px)",padding:24,borderRadius:12}}>
 <Stack gap="3"><Text fontWeight="bold">Notification history</Text>
 {!notices.length&&<Text>No notifications yet.</Text>}
 {notices.map((n,i)=><Text key={i}>{n.text} · {new Date(n.time).toLocaleString()}</Text>)}
 <Button onClick={()=>save(notices.map(n=>({...n,read:true})))}>Mark all read</Button>
 <Button variant="outline" onClick={()=>{if(window.confirm("Clear notification history?"))save([])}}>Clear history</Button>
 <Button variant="outline" onClick={()=>dialog.current?.close()}>Close</Button></Stack></dialog></>;
}
