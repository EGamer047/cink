import {RunSpeedGraph} from "../workspace/RunSpeedGraph";
import { createPortal } from "react-dom";
import { formatDate } from "../dateFormat";
import { join, writable, bytes, fileType as type, duration, normalizeSources, transferPayload, uploadParameters, normalizeTransfer } from "./fileManagerUtils";
import { useEffect, useRef, useState } from "react";
import { apiRequest } from "../api";
import { Modal } from "../Modal";
import { notify } from "../notifications";
import {listenPageAction} from "../pageActions";
import {useTourSample} from "../onboarding/tourSample";
import "./fileManagerReact.css";
import {FileBreadcrumbs} from "./FileBreadcrumbs";

type Loc={kind:"local"|"remote";id:string;path:string};
type Source=Loc&{name:string;protocol:string;available:boolean;writable?:boolean};
type Item={name:string;is_directory:boolean;size:number|null;modified:number|null;unsupported?:boolean};
type Props=Record<string,string|number|boolean|null>;
type Clip={action:"copy"|"move";sources:Loc[]};
const glyphs:Record<string,string>={check:"M5 12l4 4L19 6",down:"M12 3v14m-5-5 5 5 5-5M4 18v3h16v-3",copy:"M8 8h13v13H8zM3 16V3h13",cut:"M8 8l13 12M8 16L21 4M8 8a3 3 0 1 1-6 0 3 3 0 0 1 6 0m0 8a3 3 0 1 1-6 0 3 3 0 0 1 6 0",rename:"M4 20l4-1L21 6l-4-4L4 15z",info:"M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20M12 10v7M12 7h.1",delete:"M4 6h16M9 6V3h6v3M6 6l1 15h10l1-15",folder:"M3 6h7l2 3h9v11H3z",video:"M3 6h18v12H3zM10 9l5 3-5 3z",audio:"M9 17V5l11-2v12M9 17a3 3 0 1 1-6 0 3 3 0 0 1 6 0",image:"M3 4h18v16H3zM3 16l5-6 5 5 3-3 5 5",text:"M6 3h9l4 4v14H6zM9 11h7M9 15h7",pdf:"M6 3h9l4 4v14H6z",archive:"M5 3h14v18H5zM11 3v10",file:"M6 3h9l4 4v14H6zM15 3v5h4",more:"M5 12h.1M12 12h.1M19 12h.1",up:"M12 20V4m-6 6 6-6 6 6",plus:"M12 4v16M4 12h16",upload:"M12 16V3m-5 5 5-5 5 5M4 16v5h16v-5",grid:"M3 3h8v8H3zM14 3h8v8h-8zM3 14h8v8H3zM14 14h8v8h-8z",list:"M3 5h18M3 12h18M3 19h18"};
function Icon({name}:{name:string}){return <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={name==="more"?3:1.8} strokeLinecap="round" strokeLinejoin="round"><path d={glyphs[name]||glyphs.file}/></svg>}
function TransferCard({transfer:t}:{transfer:Props}){
 const samples=Array.isArray(t.speed_samples)?t.speed_samples as number[]:typeof t.speed_samples==="string"?[]:[];
 const history=[...Array(Math.max(0,60-samples.length)).fill(0),...samples.slice(-60)];
 const names=Array.isArray(t.source_names)?t.source_names as string[]:[];
 const title=names.length===1?names[0].split("/").pop():names.length?names.length+" items":String(t.source_name||"File transfer");
 const running=t.status==="running",percent=t.percent==null?null:Number(t.percent);
 const speed=samples.slice(-5).reduce((a,b)=>a+b,0)/Math.max(1,Math.min(5,Math.ceil(Number(t.elapsed||0))));
 const metrics:[string,string][]=t.action==="delete"?[["Selected items",String(t.files_done||0)+" / "+String(t.files||0)],["Elapsed",duration(t.elapsed)]]:[["Processing speed",bytes(speed)+"/s"],["Files",String(t.files_done||0)+" / "+String(t.files||0)],["Total size",bytes(Number(t.bytes_total||0))+(t.unknown_sizes?" + unknown":"")],["Elapsed",duration(t.elapsed)],["Time remaining",duration(t.remaining)]];
 return <details className="fm-activity-card" open={running||undefined}><summary><span className="fm-activity-icon"><Icon name={t.action==="delete"?"delete":t.action==="move"?"up":"file"}/></span><span className="fm-activity-title"><b>{t.action==="delete"?"Delete · ":""}{title}</b><small role={running?"status":undefined}>{String(running?t.phase:t.status==="success"?"Completed":"Failed")}</small></span><strong>{t.action==="delete"&&running&&Number(t.files)<=1?"Working…":percent==null?"—":Math.round(percent)+"%"}</strong></summary>
 <div className="fm-activity-body"><progress aria-label="Operation progress" value={t.action==="delete"&&running&&Number(t.files)<=1?undefined:percent??0} max={100}/><div className="fm-activity-metrics">{metrics.map(([label,value])=><span key={label}><svg className="fm-metric-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><path d={label.includes("speed")?"M3 18a9 9 0 1 1 18 0M12 14l5-6":label.includes("time")||label==="Elapsed"?"M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20Zm0 5v5l4 3":label.includes("size")?"M4 6h16v12H4zM8 10h8":"M6 3h9l4 4v14H6z"}/></svg>{label}<b>{value}</b></span>)}</div>
 {t.action!=="delete"&&<>
 <RunSpeedGraph samples={history}/></>}{t.action==="delete"&&running&&t.current&&<small>{String(t.current)}</small>}{t.error&&<p className="fm-result-bad">{String(t.error)}</p>}</div></details>;
}
function permissions(value:unknown){
 if(typeof value!=="string"||!/^[\-dlbcps][rwxstST-]{9}$/.test(value))return value;
 return ["Owner","Group","Others"].map((name,i)=>{
  const bits=value.slice(1+i*3,4+i*3),rights:string[]=[];
  if(bits[0]==="r")rights.push("Read");
  if(bits[1]==="w")rights.push("Write");
  if("xst".includes(bits[2]))rights.push(value[0]==="d"?"Enter":"Execute");
  return name+": "+(rights.join(", ")||"No access");
 }).join(" · ");
}
function Properties({item,rows:p,location,clock}:{item:Item;rows:Props;location:Loc;clock:FileClock}){
 const stamp=(v:unknown)=>v?formatDate(new Date(Number(v)*1000),clock.timezone,clock.clock_hours,clock.clock_date):null;
 const rows:[string,unknown][]=[["Type",item.is_directory?"Folder":fileTypeName(item)],["Location",location.id+"/"+String(p.path||location.path)],["Size",item.is_directory?"—":bytes(item.size)],["Modified",stamp(p.modified)||"Unavailable"],["Created",stamp(p.created)],["Accessed",stamp(p.accessed)],["Permissions",permissions(p.permissions)],["Owner ID",p.owner_id],["Group ID",p.group_id],["Files in folder",p.child_files],["Folders in folder",p.child_folders]];
 return <div className="fm-property-panel"><div className="fm-property-heading"><span className={"fm-type fm-type-"+type(item)}><Icon name={type(item)}/></span><div><strong>{item.name}</strong><small>{item.is_directory?"Folder":fileTypeName(item)}</small></div></div><dl className="fm-properties">{rows.filter(([,v])=>v!=null).map(([k,v])=><div key={k} style={{display:"contents"}}><dt>{k}</dt><dd>{String(v)}</dd></div>)}</dl></div>;
}
function fileTypeName(item:Item){return type(item)}
type FileClock={timezone:string;clock_hours:string;clock_date:string};
type FileTourPreview="file-columns"|"file-menu"|"file-bulk";
const sampleItems:Item[]=[
 {name:"Media archive",is_directory:true,size:null,modified:1797984000},
 {name:"notes.txt",is_directory:false,size:2048,modified:1797984000}
];
export function FilesPage({preview}:{preview?:FileTourPreview}={}){
 const tourSample=useTourSample();
 const [clock,setClock]=useState<FileClock>({timezone:"UTC",clock_hours:"24",clock_date:"short"});
 useEffect(()=>{if(!preview)void apiRequest<FileClock>("settings").then(setClock).catch(()=>{})},[preview]);
 const [sources,setSources]=useState<Source[]>(preview?[{kind:"local",id:"media",path:"",name:"media",protocol:"local",available:true,writable:true}]:[]),[loc,setLoc]=useState<Loc|null>(preview?{kind:"local",id:"media",path:""}:null),[items,setItems]=useState<Item[]>(preview?sampleItems:[]),[search,setSearch]=useState(""),[selected,setSelected]=useState<string[]>(preview==="file-bulk"?["Media archive"]:[]),[clip,setClip]=useState<Clip|null>(null),[grid,setGrid]=useState(false),[status,setStatus]=useState("Loading folder…"),[dialog,setDialog]=useState<{kind:string;item?:Item;value?:string;revision?:string;url?:string;rows?:Props}|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState(""),[menu,setMenu]=useState(preview==="file-menu"?"notes.txt":""),[transfers,setTransfers]=useState<Props[]>([]);
 const [menuUp,setMenuUp]=useState(false); const fileInput=useRef<HTMLInputElement>(null),root=useRef<HTMLElement>(null);
 const submitting=useRef(false),trackedTransfers=useRef(new Set<string>());
 useEffect(()=>{if(preview)return;apiRequest<unknown>("file-manager/sources").then(data=>{const s=normalizeSources<Source>(data);setSources(s);const first=s.find(x=>x.available);if(first)setLoc({kind:first.kind,id:first.id,path:""});else setStatus("No available storage sources.")}).catch(e=>setStatus(e.message))},[preview]);
 const [revision,refresh]=useState(0);
 const uploadMetrics=useRef({size:0,sent:0,start:0,samples:Array<number>(60).fill(0),second:0,last:0,server:null as {speed_samples?:number[];remaining?:number;elapsed?:number}|null});
 const [,setUploadTick]=useState(0);
 const [uploadProgress,setUploadProgress]=useState<{name:string;percent:number;index:number;total:number;phase?:string}|null>(null); const uploadRequest=useRef<XMLHttpRequest|null>(null); const uploadToken=useRef(""); const sending=useRef(true);
 useEffect(()=>{if(preview||!loc)return;let active=true;setStatus("Loading folder…");setItems([]);setSelected([]);setMenu("");apiRequest<{items:Item[]}>("file-manager/list?"+new URLSearchParams(loc)).then(d=>{if(active){setItems(d.items);setStatus(d.items.length+" items")}}).catch(e=>{if(active)setStatus(e.message)});return()=>{active=false}},[loc,revision,preview]);
 useEffect(()=>{if(preview)return;let active=true,pending=false;const load=async()=>{if(pending)return;pending=true;try{
  const records=await apiRequest<Props[]>("file-manager/transfers");if(!active)return;
  const normalized=records.map(x=>normalizeTransfer(x as Record<string,unknown>) as unknown as Props);
  for(const t of normalized){const id=String(t.id);if(t.status==="running"){trackedTransfers.current.add(id);continue;}
   if(trackedTransfers.current.delete(id)){refresh(v=>v+1);notify(t.status==="success"?(t.action==="delete"?"Deletion completed.":"Transfer completed."):String(t.error||"File operation failed."),t.status==="success"?"success":"error");}}
  setTransfers(normalized.filter(x=>x.status!=="success"||Date.now()/1000-Number(x.finished)<8));
 }catch{/* Retry on the next poll. */}finally{pending=false}};void load();const timer=setInterval(()=>void load(),1500);return()=>{active=false;clearInterval(timer)}},[preview]);
 useEffect(()=>{if(!menu)return;const close=(e:PointerEvent)=>{if(!(e.target as Element).closest(".fm-menu"))setMenu("")};const key=(e:KeyboardEvent)=>{if(e.key==="Escape")setMenu("")};document.addEventListener("pointerdown",close);document.addEventListener("keydown",key);return()=>{document.removeEventListener("pointerdown",close);document.removeEventListener("keydown",key)}},[menu]);
 const fileSample=tourSample==="file-columns"||tourSample==="file-menu"||tourSample==="file-bulk"?tourSample:null;
 const sampleRows:Item[]=[{name:"Media archive",is_directory:true,size:null,modified:1797984000},{name:"notes.txt",is_directory:false,size:2048,modified:1797984000}];
 const showingExample=!!fileSample&&(fileSample!=="file-columns"||!items.some(i=>i.name.toLowerCase().includes(search.toLowerCase())));
 const visible=showingExample?sampleRows:items.filter(i=>i.name.toLowerCase().includes(search.toLowerCase()));
 const shownSelected=showingExample?(fileSample==="file-bulk"?["Media archive"]:[]):selected;
 const shownMenu=showingExample?(fileSample==="file-menu"?"notes.txt":""):menu;
 const source=(name:string):Loc=>({...loc||{kind:"local",id:"media",path:""},path:join(loc?.path||"",name)});
 const report=(e:unknown)=>setError(e instanceof Error?e.message:String(e));
 const canWrite=(l:Loc|null)=>writable(l,sources);
 const guard=()=>{if(canWrite(loc))return true;setError("This storage is read-only.");return false};
 const toggle=(name:string)=>setSelected(s=>s.includes(name)?s.filter(n=>n!==name):[...s,name]);
 const open=(i:Item)=>{if(!loc)return;if(i.is_directory){setLoc(source(i.name));setSearch("")}else void openPreview(i)};
 async function openPreview(i:Item){
  const ext=i.name.split(".").pop()?.toLowerCase(),params=new URLSearchParams(source(i.name));
  if(["jpg","jpeg","png","gif","webp","avif","mp3","wav","ogg","mp4","webm","pdf"].includes(ext||"")){setDialog({kind:"preview",item:i,url:"/api/file-manager/preview?"+params});return}
  if(type(i)==="text"){try{const d=await apiRequest<{content:string;revision:string}>("file-manager/text?"+params);setDialog({kind:"text",item:i,value:d.content,revision:d.revision})}catch(e){report(e)}return}
  setDialog({kind:"unsupported",item:i});
 }
 async function action(kind:string,i?:Item){
  setMenu("");if(!loc)return;
  if(kind==="copy"||kind==="cut"){setClip({action:kind==="cut"?"move":"copy",sources:[source(i!.name)]});setSelected([]);return}
  if(kind==="info"&&i){try{const rows=await apiRequest<Props>("file-manager/properties?"+new URLSearchParams(source(i.name)));setDialog({kind:"properties",item:i,rows})}catch(e){report(e)}return}
  if(!guard())return;
  setDialog({kind,item:i,value:kind==="rename"?i?.name:""});
 }
 function bulk(kind:string){
  if(!loc)return;
  if(kind==="copy"||kind==="cut"){setClip({action:kind==="cut"?"move":"copy",sources:selected.map(source)});setSelected([])}
  else if(guard())setDialog({kind:"delete-selected"});
 }
 async function paste(){
  if(!loc||!clip||!guard())return;
  if(clip.action==="move"&&clip.sources.some(s=>!canWrite(s))){setError("The source is read-only.");return}
  if(submitting.current)return;submitting.current=true;
  try{const started=await apiRequest<{id:string}>("file-manager/transfers","POST",transferPayload(clip.action,clip.sources,loc));trackedTransfers.current.add(started.id);setClip(null);notify("Transfer started. View File transfers for progress.")}catch(e){report(e)}finally{submitting.current=false}
 }
 async function submit(){
  if(!dialog||!loc||!guard()||submitting.current)return;submitting.current=true;setBusy(true);setError("");
  try{
   if(dialog.kind==="delete"||dialog.kind==="delete-selected"){
    const sources=(dialog.kind==="delete-selected"?selected:[dialog.item!.name]).map(source);
    const started=await apiRequest<{id:string}>("file-manager/deletions","POST",{sources,confirm:true});
    trackedTransfers.current.add(started.id);
    setTransfers(t=>[{id:started.id,action:"delete",status:"running",phase:"Deleting",source_name:sources.length===1?sources[0].path:sources.length+" items",files:sources.length,files_done:0,percent:0},...t]);
    setDialog(null);setSelected([]);notify("Deletion started. View File transfers for progress.");return;
   }else if(dialog.kind==="text"){
    const result=await apiRequest<{recovery_file?:string}>("file-manager/text","PUT",{location:source(dialog.item!.name),content:dialog.value,revision:dialog.revision});
    setDialog(null);refresh(v=>v+1);notify(result.recovery_file?"Saved. A recovery copy remains at "+result.recovery_file:"File saved.",result.recovery_file?"warning":"success");return;
   }else await apiRequest("file-manager/action","POST",{action:dialog.kind==="new"?"mkdir":"rename",source:dialog.kind==="new"?loc:source(dialog.item!.name),name:dialog.value});
   setDialog(null);refresh(v=>v+1);notify("File operation completed.");
  }catch(e){report(e)}finally{submitting.current=false;setBusy(false)}
 }
 useEffect(()=>{
  if(!uploadProgress)return;
  const timer=setInterval(()=>{
   const m=uploadMetrics.current,second=Math.floor((performance.now()-m.start)/1000);
   if(second>m.second){for(let i=0;i<Math.min(60,second-m.second);i++){m.samples.push(i===0?Math.max(0,m.sent-m.last):0);m.samples.shift()}m.last=m.sent;m.second=second}
   setUploadTick(v=>v+1);
  },500);
  return()=>clearInterval(timer);
 },[!!uploadProgress]);
 async function cancelUpload(){
  const token=uploadToken.current;if(!token)return;
  if(sending.current){uploadRequest.current?.abort();void fetch("/api/file-manager/transfers/"+token+"/cancel",{method:"POST",headers:{"X-Cink-Request":"1"}}).catch(()=>{});return}
  try{await apiRequest("file-manager/transfers/"+token+"/cancel","POST");setUploadProgress(p=>p?{...p,phase:"Cancelling…"}:p)}catch{setUploadProgress(p=>p?{...p,phase:"Upload is finishing or cancellation is unavailable."}:p)}
 }
 async function upload(files:FileList|File[]){
  if(!loc||!guard())return;
  const list=Array.from(files);
  try{
   for(const [index,file] of list.entries()){
    if(file.size>1024**3)throw Error("Uploads are limited to 1 GiB per file.");
    uploadMetrics.current={size:file.size,sent:0,start:performance.now(),samples:Array<number>(60).fill(0),second:0,last:0,server:null};
    setUploadProgress({name:file.name,percent:0,index:index+1,total:list.length});
    uploadToken.current=Array.from(crypto.getRandomValues(new Uint8Array(16)),n=>n.toString(16).padStart(2,"0")).join("");sending.current=true;
    const poll=setInterval(()=>{if(!sending.current)void apiRequest<{phase:string;percent:number|null;speed_samples?:number[];remaining?:number;elapsed?:number}>("file-manager/transfers/"+uploadToken.current).then(d=>{uploadMetrics.current.server=d;setUploadProgress(p=>p?{...p,phase:d.phase,percent:d.percent??p.percent}:p)}).catch(()=>{})},500);
    try{await new Promise<void>((resolve,reject)=>{
     const xhr=new XMLHttpRequest();uploadRequest.current=xhr;
     xhr.open("POST","/api/file-manager/upload?"+uploadParameters(loc,file.name,uploadToken.current));
     xhr.setRequestHeader("X-Cink-Request","1");
     xhr.upload.onprogress=e=>{uploadMetrics.current.sent=e.loaded;setUploadProgress({name:file.name,percent:e.lengthComputable?e.loaded/e.total*100:0,index:index+1,total:list.length})};
     xhr.upload.onload=()=>{sending.current=false;setUploadProgress(p=>p?{...p,phase:"Uploading to storage",percent:100}:p)};
     xhr.onload=()=>{if(xhr.status>=200&&xhr.status<300)resolve();else{let detail="Upload failed";try{detail=JSON.parse(xhr.responseText).detail||detail}catch{/* unavailable */}reject(Error(detail))}};
     xhr.onerror=()=>reject(Error("Upload connection failed."));
     xhr.onabort=()=>reject(Error("Upload cancelled."));
     xhr.send(file);
    });}finally{clearInterval(poll)}
   }
   notify("Files uploaded.");
  }catch(e){report(e)}finally{uploadRequest.current=null;setUploadProgress(null);refresh(v=>v+1)}
 }
 const readOnly=!canWrite(loc);
 useEffect(()=>listenPageAction("cink-file-upload",()=>{if(!readOnly&&loc)fileInput.current?.click()}),[readOnly,loc]);
 useEffect(()=>listenPageAction("cink-file-new-folder",()=>{if(!readOnly&&loc)void action("new")}),[readOnly,loc]);
 useEffect(()=>{
  const handle=(event:Event)=>{
   const kind=(event as CustomEvent<string>).detail;
   if(kind==="select-all"){setSelected(visible.filter(i=>!i.unsupported).map(i=>i.name));return}
   if(kind==="clear"){setSelected([]);return}
   const itemsSelected=visible.filter(i=>selected.includes(i.name)&&!i.unsupported);
   if(itemsSelected.length!==1){notify("Select one file or folder first.","error");return}
   if(kind==="rename"&&readOnly){notify("This storage is read-only.","error");return}
   void action(kind,itemsSelected[0]);
  };
  window.addEventListener("cink-file-shortcut",handle);
  return()=>window.removeEventListener("cink-file-shortcut",handle);
 });
 const download=(i:Item)=>"/api/file-manager/download?"+new URLSearchParams(source(i.name));
 return <article id={preview?undefined:"file-manager"} data-tour-preview={preview} ref={root} onDragOver={e=>{if(e.dataTransfer.types.includes("Files"))e.preventDefault()}} onDrop={e=>{e.preventDefault();if(!preview)void upload(e.dataTransfer.files)}}>
 <header><div><small className="info-note">Browse and manage your configured storage.</small></div></header>
 <div data-tour="files-source" className="fm-toolbar"><label>Storage source<select value={loc?loc.kind+":"+loc.id:""} onChange={e=>{const s=sources.find(x=>x.kind+":"+x.id===e.target.value);if(s)setLoc({kind:s.kind,id:s.id,path:""});setSearch("")}}>{!loc&&<option value="">Choose storage</option>}{sources.map(s=><option key={s.kind+":"+s.id} value={s.kind+":"+s.id} disabled={!s.available}>{s.name} · {s.protocol.toUpperCase()}{s.path?" · "+s.path:""}</option>)}</select></label>
 <label>Search this folder<input data-shortcut="file-filter" type="search" placeholder="Filter files…" value={search} onChange={e=>setSearch(e.target.value)}/></label></div>
 <div data-tour="files-actions" className="fm-navigation"><button disabled={!loc?.path} data-shortcut="file-parent" aria-label="Parent folder" title="Parent folder" onClick={()=>loc&&setLoc({...loc,path:loc.path.split("/").slice(0,-1).join("/")})}><Icon name="up"/></button>
 {loc&&<FileBreadcrumbs names={[sources.find(s=>s.kind===loc.kind&&s.id===loc.id)?.name||loc.id,...loc.path.split("/").filter(Boolean)]} onSelect={i=>setLoc({...loc,path:loc.path.split("/").filter(Boolean).slice(0,i).join("/")})}/>}
 <button disabled={readOnly} onClick={()=>void action("new")}><Icon name="plus"/> New folder</button><button disabled={readOnly} onClick={()=>fileInput.current?.click()}><Icon name="upload"/> Upload</button>
 <button data-shortcut="file-view" aria-label="Switch file view" title="Switch file view" onClick={()=>setGrid(!grid)}><Icon name="folder"/></button><input ref={fileInput} type="file" multiple hidden onChange={e=>{if(e.target.files)void upload(e.target.files);e.target.value=""}}/></div>

 {!!transfers.length&&<section className="fm-activity"><details className="fm-activity-list" open={transfers.some(t=>t.status==="running")||undefined}><summary>File transfers <span>{transfers.filter(t=>t.status==="running").length} active</span></summary><div className="fm-activity-cards">{transfers.map((t,i)=><TransferCard key={String(t.id||i)} transfer={t}/>)}</div></details></section>}
 <div className="fm-status" role="status">{showingExample?sampleRows.length+" items":status}{readOnly&&loc?" · Read-only":""}</div>
 <div data-tour="files-list" className={"fm-table"+(grid&&!fileSample?" fm-grid":"")}>{visible.length?<><div className="fm-table-head"><span className="fm-heading-name"><input type="checkbox" aria-label="Select all items" ref={el=>{if(el){const valid=visible.filter(i=>!i.unsupported);el.indeterminate=valid.some(i=>shownSelected.includes(i.name))&&!valid.every(i=>shownSelected.includes(i.name))}}} checked={visible.some(i=>!i.unsupported)&&visible.filter(i=>!i.unsupported).every(i=>shownSelected.includes(i.name))} onChange={e=>setSelected(e.target.checked?visible.filter(i=>!i.unsupported).map(i=>i.name):[])}/> Name</span><span>Size</span><span>Modified</span><span>Actions</span></div>
 {visible.map(i=><div className="fm-row" key={i.name} data-tour-example={showingExample||undefined}><div className="fm-name"><input className="fm-select" type="checkbox" aria-label={"Select "+i.name} checked={shownSelected.includes(i.name)} disabled={i.unsupported} onChange={()=>toggle(i.name)}/><span className={"fm-type fm-type-"+type(i)}><Icon name={type(i)}/></span><button className="link" title={i.name} disabled={i.unsupported} onClick={()=>open(i)}>{i.name}</button></div><small className="fm-size">{i.is_directory?"Folder":bytes(i.size)}</small><small className="fm-modified">{i.modified?formatDate(new Date(i.modified*1000),clock.timezone,clock.clock_hours,clock.clock_date):"—"}</small>
 <div className="fm-actions"><div className="fm-menu" style={{position:"relative",zIndex:shownMenu===i.name?7:undefined}}><button className="fm-menu-trigger" aria-label={"Actions for "+i.name} aria-expanded={shownMenu===i.name} onClick={e=>{const r=e.currentTarget.getBoundingClientRect();setMenuUp(window.innerHeight-r.bottom<260&&r.top>260);setMenu(shownMenu===i.name?"":i.name)}}><Icon name="more"/></button>{shownMenu===i.name&&<div className={"fm-menu-items"+(menuUp&&!showingExample?" fm-menu-up":"")}>{!i.is_directory&&<a href={download(i)}><Icon name="down"/> Download</a>}{(["copy","cut","rename","info","delete"] as const).map(k=><button key={k} className={k==="delete"?"bad":undefined} disabled={i.unsupported||(readOnly&&["cut","rename","delete"].includes(k))} onClick={()=>void action(k,i)}><Icon name={k}/>{({copy:"Copy",cut:"Cut",rename:"Rename",info:"Properties",delete:"Delete"})[k]}</button>)}</div>}</div></div></div>)}</>:<p className="fm-empty">{status==="Loading folder…"?status:"No files or folders to show."}</p>}</div>
 {(!!shownSelected.length||clip)&&<div className="fm-selection">{shownSelected.length?<><span className="fm-selection-count" aria-label={shownSelected.length+" selected"}><Icon name="check"/><b>{shownSelected.length}</b></span><button data-shortcut="file-copy" aria-label="Copy selected" title="Copy" onClick={()=>bulk("copy")}><Icon name="copy"/> <span className="fm-action-label">Copy</span></button><button data-shortcut="file-cut" aria-label="Cut selected" title="Cut" disabled={readOnly} onClick={()=>bulk("cut")}><Icon name="cut"/> <span className="fm-action-label">Cut</span></button><button data-shortcut="file-delete" aria-label="Delete selected" title="Delete" className="bad" disabled={readOnly} onClick={()=>bulk("delete")}><Icon name="delete"/> <span className="fm-action-label">Delete</span></button><button aria-label="Clear selection" onClick={()=>setSelected([])}>×</button></>:<><span>{clip?.sources.length} item(s) {clip?.action==="move"?"cut":"copied"}</span><button data-shortcut="file-paste" disabled={readOnly} onClick={()=>void paste()}><Icon name="copy"/> Paste here</button><button onClick={()=>setClip(null)}>×</button></>}</div>}
 <small className="info-note">Drop files here to upload, up to 1 GiB per file.</small>
 {uploadProgress&&<UploadProgressDialog progress={uploadProgress} metrics={uploadMetrics.current} cancel={()=>void cancelUpload()}/>}
 {error&&<Modal title="File manager" onClose={()=>setError("")}><p role="alert">{error}</p><button onClick={()=>setError("")}>Close</button></Modal>}
 {dialog&&<Modal title={dialog.kind==="properties"?"File properties":dialog.item?.name&&["preview","text","unsupported"].includes(dialog.kind)?dialog.item.name:({new:"New folder",rename:"Rename item",delete:"Delete item","delete-selected":"Delete selected items"} as Record<string,string>)[dialog.kind]||"File"} onClose={()=>setDialog(null)}>
 {dialog.kind==="preview"&&<div className="fm-preview">{type(dialog.item!)==="image"?<img src={dialog.url} alt="File preview"/>:type(dialog.item!)==="audio"?<audio controls src={dialog.url}/>:type(dialog.item!)==="video"?<video controls src={dialog.url}/>:<iframe title="PDF preview" src={dialog.url} style={{width:"100%",height:"65vh"}}/>}</div>}
 {dialog.kind==="properties"&&<Properties clock={clock} item={dialog.item!} rows={dialog.rows||{}} location={source(dialog.item!.name)}/>}
 {dialog.kind==="unsupported"&&<p>Preview is unavailable for this format. <a href={download(dialog.item!)}>Download file</a></p>}
 {["new","rename","text","delete","delete-selected"].includes(dialog.kind)?<form className="fm-dialog-form" onSubmit={e=>{e.preventDefault();void submit()}}>
 {["new","rename"].includes(dialog.kind)&&<label>{dialog.kind==="new"?"Folder name":"New name"}<input required value={dialog.value||""} onChange={e=>setDialog({...dialog,value:e.target.value})}/></label>}
 {dialog.kind==="text"&&<><label>Text content<textarea className="fm-text-editor" value={dialog.value||""} onChange={e=>setDialog({...dialog,value:e.target.value})}/></label><small>UTF-8 text · Maximum 2 MB</small></>}
 {dialog.kind.startsWith("delete")&&<p>Permanently delete {dialog.kind==="delete-selected"?selected.length+" selected items":dialog.item?.name} and any contents?</p>}
 <footer><button type="button" onClick={()=>setDialog(null)}>Cancel</button><button className={dialog.kind.startsWith("delete")?"bad":"primary"} disabled={busy}>{dialog.kind==="new"?"Create":dialog.kind==="rename"?"Rename":dialog.kind==="text"?"Save file":"Delete"}</button></footer></form>:<button onClick={()=>setDialog(null)}>Close</button>}
 </Modal>}
 </article>;
}
















function UploadProgressDialog({progress,metrics,cancel}:{progress:{name:string;percent:number;index:number;total:number;phase?:string};metrics:{size:number;sent:number;start:number;samples:number[];server:{speed_samples?:number[];remaining?:number;elapsed?:number}|null};cancel:()=>void}){
 const ref=useRef<HTMLDialogElement>(null);
 useEffect(()=>{const d=ref.current;d?.showModal();return()=>{if(d?.open)d.close()}},[]);
 const elapsed=Math.max(.001,(performance.now()-metrics.start)/1000);
 const samples=metrics.server?.speed_samples||metrics.samples;
 const recent=samples.slice(-5);
 const speed=metrics.server?recent.reduce((a,b)=>a+b,0)/Math.max(1,Math.min(5,Math.ceil(metrics.server.elapsed||0))):metrics.sent/elapsed,remaining=metrics.server?metrics.server.remaining??null:speed?(metrics.size-metrics.sent)/speed:null;

 return createPortal(<dialog ref={ref} className="react-modal fm-upload-dialog" aria-label="Uploading files" onCancel={e=>e.preventDefault()}>
  <header><span className="fm-activity-icon"><Icon name="upload"/></span><div><h2>Uploading files</h2><small>File {progress.index} of {progress.total}</small></div></header>
  <div className="fm-upload-body"><b>{progress.name}</b><small role="status">{progress.phase||"Sending from browser"} · {Math.round(progress.percent)}%</small>
  <progress value={progress.percent} max={100}/>
  <div className="fm-activity-metrics"><span>Speed<b>{bytes(speed)}/s</b></span><span>File size<b>{bytes(metrics.size)}</b></span><span>Elapsed<b>{duration(elapsed)}</b></span><span>Time remaining<b>{remaining==null?"—":duration(remaining)}</b></span></div>
  <RunSpeedGraph samples={samples}/>

  <footer><button type="button" onClick={cancel}>Cancel upload</button></footer></div>
 </dialog>,document.body)
}
