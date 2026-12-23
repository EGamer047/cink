import {createRoot} from "react-dom/client";
import {flushSync} from "react-dom";
import {SyncGuide} from "../workspace/SyncGuide";
import {DirectoryRow} from "../files/Directories";
import type {PreviewKind} from "./tours";

// The tour renders the same components as the workspace without saving data
// or exposing their controls to pointer or keyboard interaction.
export function createActualPreview(kind:PreviewKind){
 const host=document.createElement("div");
 host.className=kind==="wizard"?"cink-tour-actual-wizard":"cink-tour-directory-example";
 host.dataset.example=kind;
 host.setAttribute("aria-hidden","true");
 host.inert=true;
 const parent=kind==="directory-actions"?document.querySelector('[data-tour="directory-list"]'):document.body;
 (parent||document.body).append(host);
 const root=createRoot(host);
 const noop=()=>{};
 flushSync(()=>root.render(kind==="wizard"
  ? <SyncGuide preview onClose={noop} onContinue={noop} onDirect={noop} onSaved={noop}/>
  : <DirectoryRow directory={{id:"tour-example",name:"Example media folder",mount:"media",connection_id:null,path:"archive"}} available onEdit={noop} onRemove={noop}/>));
 return {element:host,dispose:()=>{root.unmount();host.remove()}};
}
