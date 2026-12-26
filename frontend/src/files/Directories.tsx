import {ActionIcon} from "./ResourceActionIcon";
import { useTourSample } from "../onboarding/tourSample";
import { listenPageAction } from "../pageActions";
import { useEffect, useState, type FormEvent } from "react";
import { apiRequest } from "../api";
import { Modal } from "../Modal";
import { notify } from "../notifications";
import { InlineSource } from "./InlineSource";
import { sourceRequest } from "./sourceRequest";
import { directoryPath, directoryPayload } from "./directoryUtils";
import "./directoryReact.css";

export type Mount={id:string;path:string;available:boolean;can_manage_access?:boolean};
export type Connection={id:string;name:string;protocol:string};
export type Directory={id:string;name:string;mount:string|null;connection_id:string|null;path:string;can_manage_access?:boolean};
type Folder={name:string;is_directory:boolean};
function useDirectoryData(){
 const [data,setData]=useState<{directories:Directory[];mounts:Mount[];connections:Connection[]}>({directories:[],mounts:[],connections:[]});
 const [version,reload]=useState(0),[error,setError]=useState("");
 useEffect(()=>{
  const refresh=()=>reload(v=>v+1);
  window.addEventListener("focus",refresh);window.addEventListener("cink-settings-change",refresh);
  return()=>{window.removeEventListener("focus",refresh);window.removeEventListener("cink-settings-change",refresh)};
 },[]);
 useEffect(()=>{let active=true;Promise.all([apiRequest<Directory[]>("directories"),apiRequest<Mount[]>("mounts"),apiRequest<Connection[]>("connections")]).then(([directories,mounts,connections])=>{if(active){setData({directories,mounts,connections});setError("")}}).catch(e=>{if(active)setError(e.message)});return()=>{active=false}},[version]);
 return {...data,error,reload:()=>reload(v=>v+1)};
}
export function FolderIcon({remote=false,protocol=""}:{remote?:boolean;protocol?:string}){
 return <span className={"directory-icon"+(remote?" remote":"")} aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d={protocol==="sftp"?"M12 3l8 3v6c0 5-4 8-8 10-4-2-8-5-8-10V6zM9 12l2 2 4-5":protocol==="webdav"?"M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0zM3 12h18M12 3c5 5 5 13 0 18-5-5-5-13 0-18z":protocol==="ftp"?"M3 7h18M3 17h18M6 4L3 7l3 3m12 4 3 3-3 3":protocol==="ftps"?"M4 7h11m-8-3L4 7l3 3m5 5h8v6h-8zM14 15v-3a2 2 0 0 1 4 0v3":protocol==="smb"?"M3 4h18v13H3zM8 21h8m-4-4v4":"M3 6h7l2 3h9v11H3z"}/></svg></span>
}
export function DirectoryRow({directory:d,remote,available,onEdit,onRemove,example=false}:{directory:Directory;remote?:Connection;available:boolean;onEdit:()=>void;onRemove:()=>void;example?:boolean}){
 return <div className="directory-row" id={"directory-"+d.id} data-tour-example={example||undefined} inert={example||undefined}><FolderIcon remote={!!d.connection_id} protocol={remote?.protocol}/><div><b>{d.name}</b><small>{(remote?.name||d.mount||"Unavailable source")+"/"+d.path.replace(/^\/+/,"")}{!available&&" · Unavailable"}</small></div><button aria-label="Edit directory" title="Edit" onClick={onEdit}><ActionIcon name="edit"/></button><button aria-label="Remove directory" title="Remove" className="bad" onClick={onRemove}><ActionIcon name="remove"/></button>{d.can_manage_access&&<button type="button" data-resource-access="directory" data-resource-id={d.id} aria-label="Access controls" title="Access controls"><ActionIcon name="access"/></button>}</div>;
}
function DirectoryPicker({source,start,onPick,onClose}:{source:string;start:string;onPick:(p:string)=>void;onClose:()=>void}){
 const split=source.indexOf(":"),kind=source.slice(0,split),id=source.slice(split+1);
 const [path,setPath]=useState(()=>{try{return kind==="remote"?directoryPath(start):""}catch{return ""}}),[items,setItems]=useState<Folder[]>([]),[loading,setLoading]=useState(true),[error,setError]=useState(""),[version,reload]=useState(0),[creating,setCreating]=useState(false),[name,setName]=useState(""),[createError,setCreateError]=useState("");
 useEffect(()=>{let active=true;setLoading(true);setError("");const query=new URLSearchParams({kind,id,path});
  const route=kind==="remote"?"connections/"+encodeURIComponent(id)+"/files?"+new URLSearchParams({path}):"file-manager/list?"+query;
  apiRequest<{items?:Folder[]}>(route).then(d=>{if(!Array.isArray(d?.items))throw Error("Could not read the folder listing. Please retry.");if(active)setItems(d.items.filter(i=>i.is_directory))}).catch(e=>{if(active){setItems([]);setError(e.message)}}).finally(()=>{if(active)setLoading(false)});
  return()=>{active=false};
 },[kind,id,path,version]);
 const parts=path.split("/").filter(Boolean);
 async function create(e:FormEvent){e.preventDefault();const clean=name.trim();if(!clean||/[\\/]/.test(clean)||[".",".."].includes(clean)){setCreateError("Enter a single folder name.");return}
  try{await sourceRequest("file-manager/action","POST",{action:"mkdir",source:{kind:"local",id,path},name:clean});setCreating(false);setName("");setCreateError("");setPath([...parts,clean].join("/"));notify("Folder created.")}catch(e){setCreateError(e instanceof Error?e.message:String(e))}
 }
 return <Modal title={kind==="remote"?"Browse remote folders":"Choose folder"} onClose={onClose}><div className="directory-picker">
 {kind==="local"&&<label className="directory-mount-label">Mounted storage<select value={id} disabled><option value={id}>{id}</option></select></label>}
 <div className="directory-crumbs"><button disabled={!path} aria-label="Parent folder" onClick={()=>setPath(parts.slice(0,-1).join("/"))}>↑</button>
 {["Root",...parts].map((p,i)=><span key={i}>{i>0&&" / "}<button className="link" onClick={()=>setPath(parts.slice(0,i).join("/"))}>{p}</button></span>)}
 {kind==="local"&&<button onClick={()=>{setCreating(true);setCreateError("")}}>New folder</button>}</div>
 <div className="directory-picker-heading"><b>Folders</b><small>{!loading&&!error&&items.length+" folders"}</small></div>
 <div className="directory-folder-list">{loading?<p>Loading…</p>:error?<><p role="alert">{error}</p><button onClick={()=>reload(v=>v+1)}>Retry folder</button></>:items.length?items.map(i=><button key={i.name} onClick={()=>setPath([...parts,i.name].join("/"))}><FolderIcon/><span>{i.name}</span><b>›</b></button>):<p>This folder has no subfolders.</p>}</div>
 <footer><button className="primary" disabled={loading||!!error} onClick={()=>{onPick(path);onClose()}}>Use this folder</button></footer>
 </div>{creating&&<Modal title="New folder" onClose={()=>{setCreating(false);setName("");setCreateError("")}}><form className="directory-form" onSubmit={create}><label>Name<input required value={name} onChange={e=>setName(e.target.value)}/></label>{createError&&<p role="alert">{createError}</p>}<footer><button type="button" onClick={()=>{setCreating(false);setName("");setCreateError("")}}>Cancel</button><button className="primary">Create</button></footer></form></Modal>}</Modal>;
}
export function DirectoryModal({existing,initialSource,mounts,connections,onClose,onSaved,onReload}:{existing:Directory|null;initialSource:string;mounts:Mount[];connections:Connection[];onClose:()=>void;onSaved:(id:string)=>void;onReload:()=>void}){
 const [name,setName]=useState(existing?.name||""),[source,setSource]=useState(existing?(existing.mount?"local:"+existing.mount:"remote:"+existing.connection_id):initialSource),[path,setPath]=useState(existing?.path||""),[error,setError]=useState(""),[picker,setPicker]=useState(false),[busy,setBusy]=useState(false);
 async function save(e:FormEvent){e.preventDefault();setError("");setBusy(true);
  try{const data=directoryPayload(name,source,path);
   if(data.mount)await sourceRequest("files?"+new URLSearchParams({mount:data.mount,path:data.path}));
   const result=await sourceRequest<{id:string}>("directories"+(existing?"/"+encodeURIComponent(existing.id):""),existing?"PUT":"POST",data);
   onSaved(result.id);onClose();
  }catch(e){setError(e instanceof Error?e.message:String(e))}finally{setBusy(false)}
 }
 const remote=source.startsWith("remote:");
 return <Modal title={existing?"Edit directory":"Add directory"} onClose={onClose}><form className="directory-form" onSubmit={save}>
 <label>Directory name<input required placeholder="Downloads" value={name} onChange={e=>setName(e.target.value)}/></label>
 <label>Storage source<select required value={source} onChange={e=>{setSource(e.target.value);setPath("");setError("")}}>
 {!source&&<option value="">Choose storage</option>}
 {mounts.filter(m=>m.available).map(m=><option key={m.id} value={"local:"+m.id}>Local storage · {m.id}</option>)}
 {connections.map(c=><option key={c.id} value={"remote:"+c.id}>{c.protocol.toUpperCase()} · {c.name}</option>)}
 </select></label>
 <InlineSource onCreated={id=>{onReload();setSource("remote:"+id);setPath("")}}/>
 <div className="directory-path"><label>Folder path<input placeholder="Leave blank for the root" value={path} onChange={e=>setPath(e.target.value)}/></label>
 {source&&<button type="button" onClick={()=>setPicker(true)}><FolderIcon/> Browse or create folder</button>}
 <small>{remote?"Browse folders under the configured remote root.":source?"Choose an existing folder or create one while browsing.":"No available storage source."}</small></div>
 <p className="info-note">Directories are saved on the server for reuse in sync jobs.</p><small className="info-note">General users access directories through File Manager. Directory access rules also apply there.</small>
 {error&&<p role="alert">{error}</p>}
 <footer><button type="button" onClick={onClose}>Cancel</button><button className="primary" disabled={busy||!source}>Save directory</button></footer>
 </form>{picker&&<DirectoryPicker source={source} start={path} onPick={setPath} onClose={()=>setPicker(false)}/>}</Modal>;
}
export function DirectoriesPage(){
 const tourSample=useTourSample();
 const data=useDirectoryData(),[edit,setEdit]=useState<Directory|null|undefined>(undefined),[remove,setRemove]=useState<Directory|null>(null);
 useEffect(()=>{const id=new URLSearchParams(location.search).get("select");if(id&&data.directories.some(d=>d.id===id))document.getElementById("directory-"+id)?.scrollIntoView({block:"center"})},[data.directories]);
 const initial=()=>data.mounts.find(m=>m.available)?"local:"+data.mounts.find(m=>m.available)!.id:data.connections[0]?"remote:"+data.connections[0].id:"";
 useEffect(()=>listenPageAction("cink-add-directory",()=>setEdit(null)),[]);
 async function confirm(){if(!remove)return;const id=remove.id;setRemove(null);try{await sourceRequest("directories/"+encodeURIComponent(id),"DELETE");data.reload()}catch(e){notify(e instanceof Error?e.message:String(e),"error")}}
 return <div className="directory-page"><article data-tour="directory-list"><header><h2>Saved directories</h2></header>
 {data.error&&<p role="alert">{data.error}</p>}
 {!data.directories.length&&(tourSample==="directory-row"?<DirectoryRow example directory={{id:"tour-example",name:"Example media folder",mount:"media",connection_id:null,path:"archive"}} available onEdit={()=>{}} onRemove={()=>{}}/>:<div className="directory-empty"><FolderIcon/><b>No directories saved</b><small>Add a mounted folder or remote path.</small></div>)}
 {data.directories.map(d=>{const remote=data.connections.find(c=>c.id===d.connection_id),available=d.mount?data.mounts.some(m=>m.id===d.mount&&m.available):!!remote;return <DirectoryRow key={d.id} directory={d} remote={remote} available={available} onEdit={()=>setEdit(d)} onRemove={()=>setRemove(d)}/>})}
 </article><article data-tour="directory-mounts"><h2>Mounted storage</h2>{data.mounts.length?data.mounts.map(m=><div className="directory-row" key={m.id}><FolderIcon remote/><div><b>{m.id}</b><small>{m.path} · {m.available?"Available":"Unavailable"}</small></div>{m.can_manage_access&&<button type="button" data-resource-access="mount" data-resource-id={m.id} aria-label="Access controls" title="Access controls"><ActionIcon name="access"/></button>}</div>):<p>No mounts configured.</p>}</article>
 {edit!==undefined&&<DirectoryModal existing={edit} initialSource={initial()} mounts={data.mounts} connections={data.connections} onClose={()=>setEdit(undefined)} onSaved={data.reload} onReload={data.reload}/>}
 {remove&&<Modal title="Remove directory" onClose={()=>setRemove(null)}><div className="directory-form"><p>Remove this saved directory? Files will remain.</p><footer><button onClick={()=>setRemove(null)}>Cancel</button><button className="bad" onClick={()=>void confirm()}>Confirm</button></footer></div></Modal>}
 </div>;
}
