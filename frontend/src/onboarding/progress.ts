import {apiRequest} from "../api";

export type Progress={revision:string;disabled:boolean;seen:string[]};
// A single in-memory handoff from authentication to the workspace.
let pending:{username:string;promise:Promise<Progress>}|undefined;
export function prefetchProgress(username?:string){
 if(!username){pending=undefined;return}
 if(pending?.username===username)return;
 const promise=apiRequest<Progress>("onboarding");
 pending={username,promise};
 void promise.catch(()=>{if(pending?.promise===promise)pending=undefined});
}
export function takeProgress(username:string){
 if(pending?.username!==username)return apiRequest<Progress>("onboarding");
 const promise=pending.promise;pending=undefined;return promise;
}
