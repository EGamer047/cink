import { apiRequest } from "../api";
import "./waitDialog.css";
export async function sourceRequest<T>(path:string,method="GET",body?:unknown):Promise<T>{
 return waitForOperation(()=>apiRequest<T>(path,method,body));
}
export async function waitForOperation<T>(operation:()=>Promise<T>):Promise<T>{
 const dialog=document.createElement("dialog");
 dialog.className="wait-dialog";
 dialog.setAttribute("aria-label","Operation in progress");
 dialog.innerHTML='<div class="wait-content"><span class="wait-spinner" aria-hidden="true"></span><div role="status"><b>Working…</b><small>Please wait while Cink Stor completes this operation.</small></div></div>';
 dialog.addEventListener("cancel",e=>e.preventDefault());
 document.body.append(dialog);dialog.showModal();
 const started=performance.now();
 try{return await operation()}
 finally{const remaining=450-(performance.now()-started);if(remaining>0)await new Promise(resolve=>setTimeout(resolve,remaining));dialog.close();dialog.remove()}
}
