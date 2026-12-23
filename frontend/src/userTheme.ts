import {useEffect,useState} from "react";
import {apiRequest} from "./api";
import {notify} from "./notifications";

type UserTheme={theme:string;dark_palette:string;light_palette:string;dark_custom:string|null;light_custom:string|null;windows95_unlocked:boolean};
const defaults:UserTheme={theme:"dark",dark_palette:"mint",light_palette:"mint",dark_custom:null,light_custom:null,windows95_unlocked:false};
function apply(value:UserTheme){
 try{
  localStorage.setItem("theme",value.theme);
  for(const mode of ["dark","light"] as const){
   localStorage.setItem("palette-"+mode,value[`${mode}_palette`]);
   const custom=value[`${mode}_custom`];
   if(custom)localStorage.setItem("custom-"+mode,custom);else localStorage.removeItem("custom-"+mode);
  }
  if(value.windows95_unlocked)localStorage.setItem("windows95-unlocked","yes");else localStorage.removeItem("windows95-unlocked");
  localStorage.removeItem("modernTheme");
 }catch{/* Storage may be unavailable. */}
 window.dispatchEvent(new Event("cink-theme-change"));
}
function read():UserTheme{
 return {theme:localStorage.getItem("theme")||"dark",dark_palette:localStorage.getItem("palette-dark")||"mint",light_palette:localStorage.getItem("palette-light")||"mint",dark_custom:localStorage.getItem("custom-dark"),light_custom:localStorage.getItem("custom-light"),windows95_unlocked:localStorage.getItem("windows95-unlocked")==="yes"};
}
export function useUserTheme(username:string|undefined){
 const [ready,setReady]=useState<string|undefined>();
 useEffect(()=>{
  let live=true,loaded=false,saving=false,pending:UserTheme|undefined;
  if(!username){setReady(undefined);apply(defaults);return}
  const save=async()=>{
   if(saving)return;
   saving=true;
   try{
    while(live&&pending){const next=pending;pending=undefined;await apiRequest("settings/theme","PUT",next)}
   }catch(e){if(live)notify((e as Error).message,"error")}
   finally{saving=false}
  };
  const changed=()=>{if(loaded){try{pending=read();void save()}catch{/* Storage unavailable */}}};
  void apiRequest<UserTheme>("settings/theme").then(value=>{if(live)apply(value)}).catch(()=>{if(live)apply(defaults)}).finally(()=>{
   if(live){loaded=true;window.addEventListener("cink-theme-change",changed);setReady(username)}
  });
  return()=>{live=false;window.removeEventListener("cink-theme-change",changed)};
 },[username]);
 return ready===username&&!!username;
}
