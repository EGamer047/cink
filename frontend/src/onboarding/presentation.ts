export type ReleasePresentation="checking"|"waiting"|"showing"|"ready";
export type ReleasePresentationAction={type:"checked";unread:boolean}|{type:"opened"}|{type:"closed"};

// Automatic tours wait for the release dialog to finish its entire lifecycle.
export function releasePresentation(state:ReleasePresentation,action:ReleasePresentationAction):ReleasePresentation{
 if(action.type==="checked")return action.unread?"waiting":"ready";
 if(action.type==="opened")return "showing";
 if(action.type==="closed")return "ready";
 return state;
}

export async function withPresentationTimeout<T>(operation:Promise<T>,milliseconds=5000):Promise<T>{
 let timer:ReturnType<typeof setTimeout>|undefined;
 try{return await Promise.race([operation,new Promise<never>((_,reject)=>{
  timer=setTimeout(()=>reject(Error("Release notification request timed out.")),milliseconds);
 })])}finally{if(timer)clearTimeout(timer)}
}
