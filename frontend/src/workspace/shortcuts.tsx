import {useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent} from "react";
import {apiRequest} from "../api";
import {Modal} from "../Modal";
import extraActions from "../../../app/shortcut-actions.json";
export {extraActions};
import "./shortcuts.css";

export const shortcutActions = [
 {id:"dashboard",label:"Go to Dashboard",group:"Navigation",binding:"g d"},
 {id:"sync",label:"Go to Sync operations",group:"Navigation",binding:"g o"},
 {id:"directories",label:"Go to Directories",group:"Navigation",binding:"g r"},
 {id:"sources",label:"Go to Sync sources",group:"Navigation",binding:"g s"},
 {id:"files",label:"Go to File manager",group:"Navigation",binding:"g f"},
 {id:"settings",label:"Go to Settings",group:"Navigation",binding:"g ,"},
 {id:"users",label:"Go to User management",group:"Navigation",binding:"g u"},
 {id:"search",label:"Global search",group:"General",binding:"v k"},
 {id:"shortcuts",label:"Open shortcut help",group:"General",binding:"?"},
 {id:"sidebar",label:"Toggle sidebar",group:"General",binding:"v s"},
 {id:"new_job",label:"Add new sync job",group:"Sync Operations",binding:"n"},
 {id:"upload",label:"Upload file",group:"File Manager",binding:"u"},
 {id:"new_folder",label:"Create new folder",group:"File Manager",binding:"f"},
 {id:"refresh",label:"Refresh current page",group:"General",binding:"r"},
 ...extraActions,
] as const;
export type ShortcutId=typeof shortcutActions[number]["id"];
export type ShortcutMap=Record<string,string>;
export const defaultShortcuts=Object.fromEntries(shortcutActions.map(a=>[a.id,a.binding]));
const modifierKey:Record<string,string>={Control:"Ctrl",Alt:"Alt",Shift:"Shift",Meta:"Meta"};
export function heldCombinations() {
 const held=new Map<string,string>();
 return {
  down(e:KeyboardEvent) {
   const key=keyStroke(e);
   const plain=key&&!key.includes("+")?key:"";
   const prefixes=[...held.entries()].filter(([code])=>code!==(e.code||e.key)).map(([,v])=>v);
   const combo=key&&!key.includes("+")&&prefixes.length===1
    ? prefixes[0].toUpperCase()+"+"+key.toUpperCase():key;
   if(plain&&!e.repeat)held.set(e.code||e.key,plain);
   return combo;
  },
  up(e:KeyboardEvent){held.delete(e.code||e.key)},
  has(){return held.size>0},
  reset(){held.clear()}
 };
}
export function modifierTaps() {
 const pending=new Set<string>();
 return {
  down(e:Pick<KeyboardEvent,"key"|"repeat">) {
   if(e.repeat)return;
   if(modifierKey[e.key])pending.add(e.key);
   else pending.clear();
  },
  up(e:Pick<KeyboardEvent,"key">) {
   const tap=pending.has(e.key)?modifierKey[e.key]:"";
   pending.delete(e.key);return tap||"";
  },
  reset(){pending.clear()}
 };
}
export function keyStroke(e:Pick<KeyboardEvent,"key"|"ctrlKey"|"altKey"|"shiftKey"|"metaKey"> & Partial<Pick<KeyboardEvent,"code">>):string {
 if(["Control","Alt","Shift","Meta","AltGraph","Dead","Unidentified"].includes(e.key))return "";
 let key=e.key==="\\"?"Backslash":e.key===" "?"Space":e.key==="+"?"Plus":e.key;
 const mods=[e.ctrlKey&&"Ctrl",e.altKey&&"Alt",e.shiftKey&&"Shift",e.metaKey&&"Meta"].filter(Boolean);
 if(e.shiftKey&&/^Digit[0-9]$/.test(e.code||""))key=e.code!.slice(-1);
 // Shift-produced punctuation is represented by its resulting character.
 if(mods.length===1&&mods[0]==="Shift"&&key.length===1&&!/[a-z0-9]/i.test(key))return key;
 if(mods.length)key=key.length===1?key.toUpperCase():key;
 else if(key.length===1)key=key.toLowerCase();
 return [...mods,key].join("+");
}
export function bindingConflict(map:ShortcutMap):string {
 const entries=Object.entries(map).filter(([,v])=>v.trim());
 for(let i=0;i<entries.length;i++)for(let j=i+1;j<entries.length;j++){
  const [a,x]=entries[i],[b,y]=entries[j];
  const equivalent=(v:string)=>v.split(" ").length>1?v.split(" ").map(k=>k.length===1?k.toUpperCase():k).join("+"):v;
  if(equivalent(x)===equivalent(y)||x.startsWith(y+" ")||y.startsWith(x+" ")){
   const label=(id:string)=>shortcutActions.find(s=>s.id===id)?.label||id;
   return `“${label(a)}” conflicts with “${label(b)}”.`;
  }
 }
 return "";
}
export function Keycaps({binding}:{binding:string}){
 const steps=binding.split(" ");
 const display=steps.length>1&&steps.every(k=>k.length===1)?[steps.join("+")]:steps;
 return binding?<span className="shortcut-keycaps">{display.map((step,i)=><span key={i} className="shortcut-step">{i>0&&<small>then</small>}{step.split("+").map((key,j)=><span key={j}>{j>0&&<small> + </small>}<kbd>{key.length===1?key.toUpperCase():key}</kbd></span>)}</span>)}</span>:<span className="shortcut-unassigned">Unassigned</span>
}
export function ShortcutDialog({bindings,onClose,onSave,allowed}:{bindings:ShortcutMap;onClose:()=>void;onSave:(map:ShortcutMap)=>void;allowed:string[]}) {
 const [draft,setDraft]=useState<ShortcutMap>({...bindings}),[query,setQuery]=useState(""),[tab,setTab]=useState("All");
 const [editing,setEditing]=useState<ShortcutId|null>(null),[capture,setCapture]=useState(""),[error,setError]=useState(""),[busy,setBusy]=useState(false);
 const captureRef=useRef<HTMLInputElement>(null);
 const taps=useRef(modifierTaps());
 const held=useRef(heldCombinations());
 const editButtonRef=useRef<HTMLButtonElement|null>(null);
 useEffect(()=>{if(editing)captureRef.current?.focus()},[editing]);
 const groups=["Navigation","Sync Operations","File Manager","General","Dashboard","Settings","Workspace actions","Forms"];
 const filtered=shortcutActions.filter(a=>allowed.includes(a.id)&&(tab==="All"||a.group===tab)&&[a.label,a.group,draft[a.id]].join(" ").toLowerCase().includes(query.toLowerCase()));
 function finish(clear=false){
  if(!editing)return;
  const next={...draft,[editing]:clear?"":capture};
  const conflict=bindingConflict(next);
  if(conflict){setError(conflict);return}
  if(!clear&&!capture){setError("Press a key combination or choose Clear.");return}
  setDraft(next);setEditing(null);setCapture("");setError("");
  requestAnimationFrame(()=>editButtonRef.current?.focus());
 }
 function cancelEdit(){
  setEditing(null);setCapture("");setError("");
  requestAnimationFrame(()=>editButtonRef.current?.focus());
 }
 function captureKey(e:ReactKeyboardEvent<HTMLInputElement>){
  if(e.key==="Tab")return;
  e.preventDefault();e.stopPropagation();
  if(e.key==="Escape"){cancelEdit();return}
  if(e.key==="Enter"&&!e.ctrlKey&&!e.altKey&&!e.metaKey&&!e.shiftKey){finish();return}
  if(e.key==="Backspace"&&!e.ctrlKey&&!e.altKey&&!e.metaKey){setCapture("");setError("");return}
  const key=held.current.down(e.nativeEvent);if(!key)return;
  setCapture(key);setError("");
 }
 function releaseKey(e:ReactKeyboardEvent<HTMLInputElement>){
  held.current.up(e.nativeEvent);
 }
 async function save(){
  const conflict=bindingConflict(draft);if(conflict){setError(conflict);return}
  setBusy(true);setError("");
  try{const result=await apiRequest<{shortcuts:ShortcutMap}>("preferences/shortcuts","PUT",{shortcuts:draft});onSave(result.shortcuts);onClose()}
  catch(e){setError((e as Error).message)}finally{setBusy(false)}
 }
 const selected=shortcutActions.find(a=>a.id===editing);
 return <Modal title="Keyboard shortcuts" wide onClose={()=>editing?cancelEdit():onClose()}>
  <div className="shortcut-dialog">
   <p className="shortcut-description info-note">View and customize keyboard shortcuts for Cink Stor</p>
   <input aria-label="Search shortcuts" type="search" placeholder="Search shortcuts…" value={query} onChange={e=>setQuery(e.target.value)}/>
   <div className="shortcut-tabs" aria-label="Shortcut categories">{["All",...groups].map(g=><button type="button" key={g} aria-pressed={tab===g} onClick={()=>{setTab(g);setEditing(null);setError("")}}>{g}</button>)}</div>
   <div className="shortcut-workspace">
   <div className="shortcut-list">{groups.map(group=>{
    const items=filtered.filter(a=>a.group===group);if(!items.length)return null;
    return <section key={group} className="shortcut-group"><h3>{group==="Navigation"?"Global / Navigation":group}</h3>
     {items.map(a=><div className="shortcut-row" key={a.id}><span>{a.label}</span>
      <Keycaps binding={draft[a.id]}/><button type="button" className="shortcut-edit" aria-label={`Edit ${a.label}`} aria-pressed={editing===a.id} onClick={e=>{editButtonRef.current=e.currentTarget;setEditing(a.id);setCapture("");setError("");if(editing===a.id)captureRef.current?.focus()}}><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><path d="m4 20 4-1 12-12-3-3L5 16z"/></svg>Edit</button>
     </div>)}
    </section>
   })}{!filtered.length&&<p>No shortcuts found.</p>}</div>
   <div className="shortcut-editor" role="region" aria-label="Shortcut editor">
    <h3>{selected?"Edit shortcut":"Shortcut editor"}</h3>
    {selected?<><p className="shortcut-editor-name">{selected.label}</p>
     <div><small>Current shortcut</small><Keycaps binding={draft[selected.id]}/></div>
     <label htmlFor="shortcut-capture-input">New shortcut</label>
     <input id="shortcut-capture-input" ref={captureRef} readOnly aria-describedby="shortcut-capture-help" aria-label={`New shortcut for ${selected.label}`} placeholder="Press keys here" value={capture} onKeyDown={captureKey} onKeyUp={releaseKey} onBlur={()=>{taps.current.reset();held.current.reset()}}/>
     <p id="shortcut-capture-help" className="info-note">Hold the keys together to record one combination. A new combination replaces the previous one. Press Backspace to clear, or Enter to apply.</p>
     {error&&<p role="alert" className="shortcut-error">{error}</p>}
     <div className="shortcut-editor-actions"><button type="button" className="primary" onClick={()=>finish()}>Apply</button><button type="button" onClick={()=>finish(true)}>Clear</button><button type="button" onClick={cancelEdit}>Cancel</button></div>
    </>:<p className="info-note">Select Edit beside any action to change its shortcut. Hold the keys together to record one combination.</p>}
   </div>
   </div>
   {error&&!editing&&<p role="alert" className="shortcut-error">{error}</p>}
   <footer className="shortcut-footer"><small className="info-note">Changes are saved to your account.</small>
    <button type="button" disabled={busy} onClick={()=>{setDraft({...defaultShortcuts});setEditing(null);setError("")}}>Reset to default</button>
    <button type="button" className="primary" disabled={busy||!!editing} onClick={()=>void save()}>{busy?"Saving…":"Save shortcuts"}</button></footer>
  </div>
 </Modal>
}
