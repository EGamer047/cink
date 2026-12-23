import {useEffect,useRef,useState} from "react";
import {FolderIcon} from "../files/Directories";
import "./directory-picker.css";
type Option={value:string;label:string;endpoint:string;path:string;writable:boolean;protocol?:string;fullPath?:string};
export function DirectoryPicker({label,value,options,onChange}:{label:string;value:string;options:Option[];onChange:(v:string)=>void}){
 const [open,setOpen]=useState(false),[query,setQuery]=useState("");
 const ref=useRef<HTMLDivElement>(null),trigger=useRef<HTMLButtonElement>(null);
 useEffect(()=>{if(!open)return;const click=(e:MouseEvent)=>{if(!ref.current?.contains(e.target as Node))setOpen(false)};
 document.addEventListener("mousedown",click);return()=>document.removeEventListener("mousedown",click)},[open]);
 const sorted=[...options].sort((a,b)=>a.label.localeCompare(b.label,undefined,{numeric:true,sensitivity:"base"})||a.path.localeCompare(b.path));
 const selected=options.find(o=>o.value===value);
 const render=(o:Option)=><><FolderIcon remote={!o.endpoint.startsWith("local:")} protocol={o.protocol?.toLowerCase()}/><span className="directory-option-text"><b>{o.label}</b><small title={o.fullPath||o.path}>{o.fullPath||o.path}</small></span><span className="directory-badge" data-protocol={o.protocol?.toLowerCase()}>{o.protocol|| (o.endpoint.startsWith("local:")?"Local":"Remote")}</span></>;
 return <div className="directory-picker" ref={ref} onKeyDown={e=>{if(e.key==="Escape"&&open){e.preventDefault();e.stopPropagation();setOpen(false);trigger.current?.focus()} if(open&&["ArrowDown","ArrowUp"].includes(e.key)){e.preventDefault();const buttons=Array.from(ref.current?.querySelectorAll<HTMLButtonElement>(".directory-options-list button")||[]);const i=buttons.indexOf(document.activeElement as HTMLButtonElement);buttons[(i+(e.key==="ArrowDown"?1:-1)+buttons.length)%buttons.length]?.focus()}}}>
 <span className="directory-picker-label">{label}</span>
 <button type="button" ref={trigger} aria-label={label} title={selected?.fullPath||selected?.path} aria-expanded={open} onClick={()=>{setOpen(!open);setQuery("")}}>{selected?render(selected):<span className="directory-placeholder">Choose directory</span>} <svg className="directory-chevron" aria-hidden="true" width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="m4 6 4 4 4-4"/></svg></button>
 {open&&<div className="directory-options"><input autoFocus aria-label={"Search "+label} placeholder="Search directories" value={query} onChange={e=>setQuery(e.target.value)}/>
 <div className="directory-options-list">{sorted.filter(o=>(o.label+" "+o.endpoint+" "+o.path).toLowerCase().includes(query.toLowerCase())).map(o=><button type="button" key={o.value} aria-pressed={value===o.value} onClick={()=>{onChange(o.value);setOpen(false);trigger.current?.focus()}}>{render(o)}</button>)}</div>
 {!options.some(o=>(o.label+" "+o.endpoint+" "+o.path).toLowerCase().includes(query.toLowerCase()))&&<p>No matching directories.</p>}</div>}
 </div>;
}
