const pending=new Map<string,string>();
export function requestPageAction(name:string){
 pending.set(name,window.location.pathname);
 window.dispatchEvent(new Event(name));
}
export function listenPageAction(name:string,handler:()=>void){
 const receive=()=>{pending.delete(name);handler()};
 window.addEventListener(name,receive);
 const path=pending.get(name);
 if(path!==undefined){pending.delete(name);if(path===window.location.pathname)handler()}
 return()=>window.removeEventListener(name,receive);
}
