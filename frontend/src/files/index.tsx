import {ActionIcon} from "./ResourceActionIcon";
import { listenPageAction } from "../pageActions";
import {useTourSample} from "../onboarding/tourSample";
/* eslint-disable @typescript-eslint/no-explicit-any -- Legacy API payloads contain heterogeneous fields. */
import { notify } from "../notifications";
import { Modal } from "../Modal";
import { removeSavedSource } from "./sourceActions";
import { testSavedSource } from "./sourceSecurity";

import { apiRequest } from "../api";
import { SourceModal } from "./InlineSource";

import { useEffect, useRef, useState } from "react";
import { Stack, Text } from "@chakra-ui/react";

type Row = Record<string, any>;

const request = (path:string, method="GET", body?:unknown) => apiRequest<any>(path,method,body);
function useRows(path:string) {
  const [rows,setRows]=useState<Row[]>([]);
  const [error,setError]=useState("");
  const [version,refresh]=useState(0);
  useEffect(()=>{
   const reload=()=>refresh(v=>v+1);
   window.addEventListener("focus",reload);window.addEventListener("cink-settings-change",reload);
   return()=>{window.removeEventListener("focus",reload);window.removeEventListener("cink-settings-change",reload)};
  },[]);
  useEffect(()=>{let active=true; request(path).then(d=>{if(active){setRows(Array.isArray(d)?d:[]);setError("");}}).catch(e=>{if(active)setError(e.message)});return()=>{active=false}},[path,version]);
  return {rows,error,reload:()=>refresh(v=>v+1)};
}
function ErrorText({error}:{error:string}) {return error?<Text role="alert" color="fg.error">{error}</Text>:null}
export { DirectoriesPage } from "./Directories";
function ProtocolIcon({protocol}:{protocol:string}){
 return <span className={"source-icon source-icon-"+protocol} aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
 <path d={({
  sftp:"M12 3l8 3v6c0 5-4 8-8 10-4-2-8-5-8-10V6zM9 12l2 2 4-5",
  ftp:"M3 7h18M3 17h18M6 4L3 7l3 3m12 4 3 3-3 3",
  ftps:"M4 7h11m-8-3L4 7l3 3m5 5h8v6h-8zM14 15v-3a2 2 0 0 1 4 0v3",
  webdav:"M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0zM3 12h18M12 3c5 5 5 13 0 18-5-5-5-13 0-18z",
  smb:"M3 4h18v13H3zM8 21h8m-4-4v4",
  remote:"M18 18H6a4 4 0 0 1-.8-7.92A6 6 0 0 1 17 9a4.5 4.5 0 0 1 1 9z"
 } as Record<string,string>)[protocol]||"M3 6h7l2 3h9v11H3z"}/> </svg></span>;
}
export function SourcesPage(){
 const tourSample=useTourSample();
 const list=useRows("connections"),[edit,setEdit]=useState<Row|null>(null),[remove,setRemove]=useState<Row|null>(null),[error,setError]=useState(""),[busy,setBusy]=useState("");
 const example=tourSample==="source-row"&&!list.rows.length;
 const rows=example?[{id:"tour-source",name:"Media server",protocol:"sftp",host:"media.example",port:22,path:"/media",username:"media-user"}]:list.rows;
 const [review,setReview]=useState("");const reviewResult=useRef<((answer:boolean)=>void)|null>(null);
 useEffect(()=>{const id=new URLSearchParams(location.search).get("select");if(id&&list.rows.some(r=>r.id===id))document.getElementById("source-"+id)?.scrollIntoView({block:"center"})},[list.rows]);
 useEffect(()=>listenPageAction("cink-add-source",()=>setEdit({})),[]);
 async function test(r:Row){setBusy(r.id);setError("");try{const result=await testSavedSource(r.id,{protocol:String(r.protocol),host:String(r.host),port:Number(r.port)||null},message=>new Promise<boolean>(resolve=>{reviewResult.current=resolve;setReview(message)}));notify(result.file_read?"Connection successful. Folder and file access verified.":"Connection successful. Folder access verified.")}catch(e){notify(e instanceof Error?e.message:String(e),"error")}finally{setBusy("")}}
 async function confirmRemove(){if(!remove)return;setBusy(remove.id);try{await removeSavedSource(remove.id,()=>setRemove(null));setError("");list.reload()}catch(e){notify(e instanceof Error?e.message:String(e),"error")}finally{setBusy("")}}
 return <Stack gap="4"><article data-tour="source-list" className="source-card"><header><h2>Remote sources</h2><small>{list.rows.length} saved</small></header>
 <ErrorText error={list.error||error}/>
 {!rows.length&&<div className="source-empty"><ProtocolIcon protocol="remote"/><b>No remote sources</b><small>Add an account to use its folders in Cink Stor.</small></div>}
 {rows.map(r=><div className="source-row" id={example?undefined:"source-"+r.id} key={r.id} inert={example||undefined}><ProtocolIcon protocol={r.protocol}/><div className="source-grow"><b>{r.name}</b><small>{String(r.protocol).toUpperCase()} · {r.host}:{r.port}{r.path}</small><small>Credentials saved · {r.username}</small></div><div className="source-actions">
 <button aria-label="Edit source" title="Edit" onClick={()=>setEdit(r)}><ActionIcon name="edit"/></button><button aria-label="Remove source" title="Remove" className="bad" onClick={()=>setRemove(r)}><ActionIcon name="remove"/></button><button aria-label="Test connection" title="Test connection" disabled={!!busy} onClick={()=>void test(r)}><ActionIcon name="test"/></button>{r.can_manage_access&&<button type="button" data-resource-access="source" data-resource-id={r.id} aria-label="Access controls" title="Access controls"><ActionIcon name="access"/></button>}</div></div>)}
 </article>
 <article data-tour="source-local" className="source-card"><header><h2>Local source</h2><span className="source-badge paused">Built in</span></header><p className="info-note">Uses folders mounted into the app by the host. Select a mount and root folder in Cink Stor Directories.</p><button onClick={()=>{window.location.href="/ui/directories"}}>Manage local directories</button></article>
 {review&&<Modal title="Review SSH server key" onClose={()=>{reviewResult.current?.(false);setReview("")}}><p>{review}</p><footer className="source-review-footer"><button onClick={()=>{reviewResult.current?.(false);setReview("")}}>Cancel</button><button className="primary" onClick={()=>{reviewResult.current?.(true);setReview("")}}>Confirm</button></footer></Modal>}
 {edit&&<SourceModal source={edit.id?edit:undefined} onClose={()=>setEdit(null)} onSaved={()=>list.reload()}/>}
 {remove&&<Modal title="Remove source" onClose={()=>setRemove(null)}><div className="source-confirm"><p>Remove this source and its saved credentials?</p><footer><button onClick={()=>setRemove(null)}>Cancel</button><button className="bad" disabled={!!busy} onClick={()=>void confirmRemove()}>Confirm</button></footer></div></Modal>}
 </Stack>
}
export { FilesPage } from "./FileManager";



