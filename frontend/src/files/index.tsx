/* eslint-disable @typescript-eslint/no-explicit-any -- Legacy API payloads contain heterogeneous fields. */
import { apiRequest } from "../api";
import { InlineSource } from "./InlineSource";
import { prepareSource } from "./sourceSecurity";
import { useEffect, useState, type FormEvent } from "react";
import { Box, Button, Heading, Input, Stack, Text, NativeSelect } from "@chakra-ui/react";

type Row = Record<string, any>;
type Location = {kind:"local"|"remote"; id:string; path:string};
const request = (path:string, method="GET", body?:unknown) => apiRequest<any>(path,method,body);
function useRows(path:string) {
  const [rows,setRows]=useState<Row[]>([]);
  const [error,setError]=useState("");
  const [version,refresh]=useState(0);
  useEffect(()=>{let active=true; request(path).then(d=>{if(active){setRows(Array.isArray(d)?d:[]);setError("");}}).catch(e=>{if(active)setError(e.message)});return()=>{active=false}},[path,version]);
  return {rows,error,reload:()=>refresh(v=>v+1)};
}
function ErrorText({error}:{error:string}) {return error?<Text role="alert" color="fg.error">{error}</Text>:null}
function Field({label,value,onChange,secret=false,required=false}:{label:string;value:string;onChange:(v:string)=>void;secret?:boolean;required?:boolean}) {
 return <Box><Text mb="1">{label}</Text><Input aria-label={label} type={secret?"password":"text"} required={required} value={value} onChange={e=>onChange(e.target.value)}/></Box>
}
function FolderPicker({source,onPick}:{source:string;onPick:(path:string)=>void}) {
 const [open,setOpen]=useState(false),[path,setPath]=useState(""),[items,setItems]=useState<Row[]>([]),[error,setError]=useState("");
 useEffect(()=>{if(!open||!source)return;let active=true;const [kind,id]=source.split(":");request("file-manager/list?"+new URLSearchParams({kind,id,path})).then(d=>{if(active){setItems(d.items||[]);setError("")}}).catch(e=>{if(active)setError(e.message)});return()=>{active=false}},[open,source,path]);
 if(!source)return null;
 return <Box><Button size="sm" variant="outline" onClick={()=>{setPath("");setOpen(true)}}>Browse folders</Button>
 {open&&<Box role="dialog" aria-label="Choose folder" borderWidth="1px" rounded="lg" p="4" bg="bg" position="relative"><Text fontWeight="bold">Choose folder /{path}</Text><ErrorText error={error}/>
 <Button size="sm" onClick={()=>setPath(path.split("/").slice(0,-1).join("/"))}>Up</Button>
 {items.filter(r=>r.is_directory).map(r=><Box key={r.name}><Button variant="ghost" onClick={()=>setPath([path,r.name].filter(Boolean).join("/"))}>{r.name}</Button></Box>)}
 <Button onClick={()=>{onPick(path||"/");setOpen(false)}}>Select folder</Button> <Button variant="outline" onClick={()=>setOpen(false)}>Cancel</Button></Box>}</Box>
}
function SelectField({label,value,onChange,options}:{label:string;value:string;onChange:(v:string)=>void;options:[string,string][]}) {
 return <Box><Text mb="1">{label}</Text><NativeSelect.Root><NativeSelect.Field aria-label={label} value={value} onChange={e=>onChange(e.target.value)}>{options.map(([id,name])=><option key={id} value={id}>{name}</option>)}</NativeSelect.Field><NativeSelect.Indicator/></NativeSelect.Root></Box>
}
export function DirectoriesPage(){
 const list=useRows("directories"), mounts=useRows("mounts"), sources=useRows("connections");
 const [edit,setEdit]=useState<Row|null>(null),[error,setError]=useState("");
 async function save(e:FormEvent){e.preventDefault();if(!edit)return;try{
 const remote=String(edit.source||"").startsWith("remote:");
 await request("directories"+(edit.id?"/"+edit.id:""),edit.id?"PUT":"POST",{name:edit.name,mount:remote?null:edit.source?.replace(/^local:/,"")||null,connection_id:remote?edit.source.slice(7):null,path:edit.path||"/"});
 setEdit(null);setError("");list.reload();
 }catch(e){setError(String(e))}}
 async function remove(id:string){if(!window.confirm("Remove this directory definition?"))return;try{await request("directories/"+id,"DELETE");list.reload()}catch(e){setError(String(e))}}
 const options:[string,string][]=[...mounts.rows.map(r=>["local:"+r.id,String(r.id)] as [string,string]),...sources.rows.map(r=>["remote:"+r.id,r.name] as [string,string])];
 return <Stack gap="4"><Heading>Directories</Heading><ErrorText error={list.error||error}/><Button alignSelf="start" onClick={()=>setEdit({name:"",source:options[0]?.[0]||"",path:"/"})}>Add directory</Button>
 {edit&&<Box as="form" onSubmit={save} borderWidth="1px" rounded="lg" p="4"><Stack gap="3"><Field label="Name" required value={edit.name} onChange={name=>setEdit({...edit,name})}/><SelectField label="Storage source" value={edit.source} options={options} onChange={source=>setEdit({...edit,source})}/><Field label="Folder path" value={edit.path} onChange={path=>setEdit({...edit,path})}/><FolderPicker key={edit.source} source={edit.source} onPick={path=>setEdit({...edit,path})}/><Button type="submit">Save</Button><Button variant="outline" onClick={()=>setEdit(null)}>Cancel</Button></Stack></Box>}
 {edit&&<InlineSource onCreated={id=>{sources.reload();setEdit({...edit,source:"remote:"+id,path:"/"})}}/>}
 {list.rows.map(r=><Box key={r.id} borderWidth="1px" rounded="lg" p="4"><Text fontWeight="bold">{r.name}</Text><Text>{r.path}</Text><Button size="sm" variant="outline" onClick={()=>setEdit({...r,source:r.mount?"local:"+r.mount:"remote:"+r.connection_id})}>Edit</Button> <Button size="sm" colorPalette="red" variant="outline" onClick={()=>remove(r.id)}>Remove</Button></Box>)}</Stack>
}
export function SourcesPage(){
 const list=useRows("connections"),[edit,setEdit]=useState<Row|null>(null),[error,setError]=useState("");
 async function action(path:string,method:string,body?:unknown){try{const result=await request(path,method,body);setError("");return result}catch(e){setError(String(e));return null}}
 async function save(e:FormEvent){e.preventDefault();if(!edit)return;const {id,...data}=edit;if(!data.password&&id)delete data.password;try{const prepared=await prepareSource({...data,protocol:String(data.protocol),host:String(data.host)});if(await action("connections"+(id?"/"+id:""),id?"PUT":"POST",prepared)){setEdit(null);list.reload()}}catch(e){setError(String(e))}}
 return <Stack gap="4"><Heading>Sync sources</Heading><ErrorText error={list.error||error}/><Button alignSelf="start" onClick={()=>setEdit({name:"",protocol:"sftp",host:"",username:"",password:"",path:"/",verify_tls:true})}>Add source</Button>
 {edit&&<Box as="form" onSubmit={save} borderWidth="1px" p="4" rounded="lg"><Stack>
 {(["name","host","username","password","path","port"] as const).map(k=><Field key={k} label={k} required={!edit.id&&k==="password"||["name","host"].includes(k)} secret={k==="password"} value={String(edit[k]??"")} onChange={v=>setEdit({...edit,[k]:k==="port"?(v?Number(v):null):v})}/>)}
 <SelectField label="Protocol" value={edit.protocol} options={["sftp","ftp","ftps","webdav","smb"].map(v=>[v,v])} onChange={protocol=>setEdit({...edit,protocol})}/>
 <label><input type="checkbox" checked={edit.verify_tls} onChange={e=>setEdit({...edit,verify_tls:e.target.checked})}/> Verify TLS</label>
 <Button type="submit">Save</Button><Button variant="outline" onClick={()=>setEdit(null)}>Cancel</Button></Stack></Box>}
 {list.rows.map(r=><Box key={r.id} borderWidth="1px" rounded="lg" p="4"><Text fontWeight="bold">{r.name}</Text><Text>{r.protocol} · {r.host}</Text>
 <Button size="sm" variant="outline" onClick={()=>setEdit({...r,password:""})}>Edit</Button> <Button size="sm" variant="outline" onClick={async()=>{const result=await action("connections/"+r.id+"/test","POST");if(result)window.alert(JSON.stringify(result))}}>Test</Button>
 <Button size="sm" colorPalette="red" variant="outline" onClick={async()=>{if(window.confirm("Remove this source?")&&await action("connections/"+r.id,"DELETE"))list.reload()}}>Remove</Button></Box>)}</Stack>
}
export function FilesPage(){
 const [sources,setSources]=useState<Row[]>([]),[loc,setLoc]=useState<Location|null>(null),[items,setItems]=useState<Row[]>([]),[error,setError]=useState(""),[version,refresh]=useState(0),[selected,setSelected]=useState(""),[multiple,setMultiple]=useState<string[]>([]);
 const [transferId,setTransferId]=useState(""),[progress,setProgress]=useState<Row|null>(null);
 function select(name:string){setSelected(name);setMultiple(name?[name]:[])}
 function toggle(name:string){const next=multiple.includes(name)?multiple.filter(n=>n!==name):[...multiple,name];setMultiple(next);setSelected(next.length===1?next[0]:"")}
 const [destination,setDestination]=useState<Location|null>(null),[transferAction,setTransferAction]=useState<"copy"|"move">("copy");
 const [document,setDocument]=useState<{location:Location;content:string;revision:string}|null>(null);
 const [preview,setPreview]=useState(""),[previewType,setPreviewType]=useState("");
 useEffect(()=>{request("file-manager/sources").then(d=>setSources(Array.isArray(d)?d:d.sources||[...(d.local||[]).map((r:Row)=>({...r,kind:"local"})),...(d.remote||[]).map((r:Row)=>({...r,kind:"remote"}))])).catch(e=>setError(e.message))},[]);
 useEffect(()=>{if(!loc)return;let active=true;request("file-manager/list?"+new URLSearchParams(loc)).then(d=>{if(active){setItems(d.items||[]);setError("")}}).catch(e=>{if(active)setError(e.message)});return()=>{active=false}},[loc,version]);
 function go(path:string){if(loc){setLoc({...loc,path});select("")}}
 async function upload(file:File) {
  if(!loc)return;
  try {
   const params=new URLSearchParams({kind:loc.kind,id:loc.id,path:loc.path,name:file.name});
   const response=await fetch("/api/file-manager/upload?"+params,{method:"POST",credentials:"same-origin",headers:{"X-Cink-Request":"1"},body:file});
   if(!response.ok){const data=await response.json().catch(()=>({}));throw Error(data.detail||"Upload failed")}
   refresh(v=>v+1);setError("");
  }catch(e){setError(String(e))}
 }
 async function transfer(action:"copy"|"move"){
  if(!loc||!multiple.length||!destination)return;
  if(!window.confirm(action+" "+multiple.length+" selected item(s) to /"+destination.path+"?"))return;
  try{
   const result=await request("file-manager/transfers","POST",{action,sources:multiple.map(name=>({...loc,path:[loc.path,name].filter(Boolean).join("/")})),destination});
   setTransferId(result.id);
   let state;
   do {await new Promise(resolve=>setTimeout(resolve,500));state=await request("file-manager/transfers/"+result.id);setProgress(state)} while(state.status==="running");
   if(state.error)setError(state.error);else setError("");
   select("");setDestination(null);refresh(v=>v+1);
  }catch(e){setError(String(e))}finally{setTransferId("");setProgress(null)}
 }
 async function openText() {
  if(!loc||!selected)return;
  const location={...loc,path:[loc.path,selected].filter(Boolean).join("/")};
  try{const result=await request("file-manager/text?"+new URLSearchParams(location));setDocument({...result,location});setError("")}catch(e){setError(String(e))}
 }
 async function saveText() {
  if(!document||!window.confirm("Save changes to this file?"))return;
  try{await request("file-manager/text","PUT",document);setDocument(null);refresh(v=>v+1)}catch(e){setError(String(e))}
 }
 function openPreview() {
  if(!loc||!selected)return;
  const ext=selected.split(".").pop()?.toLowerCase()||"";
  const type=["jpg","jpeg","png","gif","webp","avif"].includes(ext)?"image":["mp3","wav","ogg"].includes(ext)?"audio":["mp4","webm"].includes(ext)?"video":ext==="pdf"?"pdf":"";
  if(!type){setError("Preview is unavailable for this file type.");return}
  setPreviewType(type);setPreview("/api/file-manager/preview?"+new URLSearchParams({...loc,path:[loc.path,selected].filter(Boolean).join("/")}));
 }
 async function operate(action:"mkdir"|"rename"|"delete"){
 if(!loc)return; const name=action==="delete"?"":window.prompt(action==="mkdir"?"Folder name":"New name");if(name===null)return;
 if(action==="delete"&&!window.confirm("Permanently delete the selected item?"))return;
 try{await request("file-manager/action","POST",{action,source:{...loc,path:action==="mkdir"?loc.path:[loc.path,selected].filter(Boolean).join("/")},name,confirm:action==="delete"});select("");refresh(v=>v+1)}catch(e){setError(String(e))}
 }
 return <Stack gap="4"><Heading>File manager</Heading><ErrorText error={error}/>
 <SelectField label="Storage source" value={loc?loc.kind+":"+loc.id:""} options={[["","Choose storage"],...sources.map(r=>[r.kind+":"+r.id,r.name||r.id] as [string,string])]} onChange={v=>{const [kind,id]=v.split(":");setLoc(v?{kind:kind as Location["kind"],id,path:""}:null);select("")}}/>
 {loc&&<><Text>/{loc.path}</Text><Box><Button size="sm" variant="outline" onClick={()=>go(loc.path.split("/").slice(0,-1).join("/"))}>Up</Button> <Button size="sm" onClick={()=>operate("mkdir")}>New folder</Button> <label>Upload <input type="file" onChange={e=>{const f=e.target.files?.[0];if(f)void upload(f);e.target.value=""}}/></label> <Button size="sm" disabled={!selected} onClick={()=>operate("rename")}>Rename</Button> <Button size="sm" disabled={!selected} colorPalette="red" onClick={()=>operate("delete")}>Delete</Button> {(["copy","move"] as const).map(action=><Button key={action} size="sm" disabled={!multiple.length} onClick={()=>{setTransferAction(action);setDestination({...loc})}}>{action}</Button>)} <Button size="sm" disabled={!selected} onClick={()=>void openText()}>Edit text</Button> <Button size="sm" disabled={!selected} onClick={openPreview}>Preview</Button> {selected&&<Button size="sm" asChild><a href={"/api/file-manager/download?"+new URLSearchParams({...loc,path:[loc.path,selected].filter(Boolean).join("/")})}>Download</a></Button>}</Box>
 {destination&&<Box borderWidth="1px" rounded="lg" p="4"><Stack gap="3"><Text fontWeight="bold">Destination for {transferAction}</Text>
 <SelectField label="Destination source" value={destination.kind+":"+destination.id} options={sources.map(r=>[r.kind+":"+r.id,r.name||r.id])} onChange={v=>{const [kind,id]=v.split(":");setDestination({kind:kind as Location["kind"],id,path:""})}}/>
 <Field label="Destination folder path" value={destination.path} onChange={path=>setDestination({...destination,path})}/>
 <FolderPicker source={destination.kind+":"+destination.id} onPick={path=>setDestination({...destination,path})}/>
 <Button disabled={!!transferId} onClick={()=>void transfer(transferAction)}>Confirm {transferAction}</Button><Button disabled={!!transferId} variant="outline" onClick={()=>setDestination(null)}>Cancel</Button></Stack></Box>}
 {transferId&&<Box role="status" borderWidth="1px" p="3"><Text>{progress?.phase||"Starting transfer"} · {progress?.files_done||0} of {progress?.files||0} files</Text>
 <Button colorPalette="red" onClick={async()=>{try{await request("file-manager/transfers/"+transferId+"/cancel","POST")}catch(e){setError(String(e))}}}>Cancel transfer</Button></Box>}
 {document&&<Box borderWidth="1px" p="4"><Stack><Text>Edit {document.location.path}</Text><textarea aria-label="File contents" rows={12} value={document.content} onChange={e=>setDocument({...document,content:e.target.value})}/><Button onClick={()=>void saveText()}>Save file</Button><Button variant="outline" onClick={()=>setDocument(null)}>Cancel</Button></Stack></Box>}
 {preview&&<Box borderWidth="1px" p="4">
 {previewType==="image"?<img src={preview} alt="File preview" style={{maxWidth:"100%",maxHeight:450}}/>:previewType==="audio"?<audio src={preview} controls/>:previewType==="video"?<video src={preview} controls style={{maxWidth:"100%"}}/>:<iframe title="File preview" src={preview} style={{width:"100%",height:400}}/>}
 <Button onClick={()=>setPreview("")}>Close preview</Button></Box>}
 {items.map(r=><Box key={r.name} p="2" borderWidth="1px" bg={selected===r.name?"bg.subtle":undefined}><input type="checkbox" aria-label={"Select "+r.name} checked={multiple.includes(r.name)} onChange={()=>toggle(r.name)}/> <Button variant="ghost" onClick={()=>select(r.name)}>{r.name}</Button>{r.is_directory&&<Button size="sm" onClick={()=>go([loc.path,r.name].filter(Boolean).join("/"))}>Open folder</Button>}</Box>)}</>}</Stack>
}





