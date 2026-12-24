export function watchUserRefresh(windowTarget:EventTarget, documentTarget:EventTarget & {visibilityState:string}, refresh:()=>void){
 const focus=()=>refresh();
 const visibility=()=>{if(documentTarget.visibilityState==="visible")refresh()};
 windowTarget.addEventListener("focus",focus);
 documentTarget.addEventListener("visibilitychange",visibility);
 return ()=>{windowTarget.removeEventListener("focus",focus);documentTarget.removeEventListener("visibilitychange",visibility)};
}

export function canDeleteUser(user:{id:number;username:string}, currentUsername?:string){
 return user.id!==1&&user.username!==currentUsername;
}
