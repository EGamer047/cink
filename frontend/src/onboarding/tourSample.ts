import {useSyncExternalStore} from "react";
import {flushSync} from "react-dom";

export type TourSample="directory-row"|"sync-row"|"source-row"|"file-columns"|"file-menu"|"file-bulk";
let current:TourSample|null=null;
const listeners=new Set<()=>void>();
const subscribe=(listener:()=>void)=>{listeners.add(listener);return()=>{listeners.delete(listener)}};
export function useTourSample(){return useSyncExternalStore(subscribe,()=>current,()=>null)}
export function setTourSample(value:TourSample|null){
 if(current===value)return;
 flushSync(()=>{current=value;listeners.forEach(listener=>listener())});
}
