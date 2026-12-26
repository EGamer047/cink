import {useState} from "react";
import {apiRequest} from "../api";
import {Modal} from "../Modal";
import {Switch} from "./SettingFields";
import {notify} from "../notifications";
export function ResourceAccessSetting({enabled,strict}:{enabled:boolean;strict:boolean}) {
 const [value,setValue]=useState(enabled),[strictValue,setStrict]=useState(strict),[confirm,setConfirm]=useState(false),[busy,setBusy]=useState(false);
 async function save(next:boolean,wipe=false,strictNext=strictValue){
  setBusy(true);
  try{const result=await apiRequest<{enabled:boolean;strict:boolean}>("settings/resource-access","PUT",{enabled:next,confirm_wipe:wipe,strict:next&&strictNext});
   setValue(result.enabled);setStrict(result.strict);setConfirm(false);window.dispatchEvent(new Event("cink-settings-change"));notify("Resource access setting saved.");
  }catch(e){notify((e as Error).message,"error")}finally{setBusy(false)}
 }
 return <div className="box controls-box"><b>Resource access controls</b>
  <Switch checked={value} onChange={v=>{if(busy)return;if(!v)setConfirm(true);else void save(true)}}>Enable resource access controls</Switch>
  <small className="warning-note">Restrict access to sync jobs, directories, sources and mounted storage.</small>
  {value&&<><Switch checked={strictValue} onChange={v=>{if(!busy)void save(true,false,v)}}>Strict resource control</Switch>
  <small className="warning-note">Hide sync jobs when their directories or mounted storage are restricted. Sync source rules apply to source management.</small></>}
  {confirm&&<Modal title="Disable resource access controls?" onClose={()=>setConfirm(false)}><p>Disabling permanently removes all resource access restrictions. This cannot be undone.</p><footer><button onClick={()=>setConfirm(false)}>Cancel</button><button className="bad" disabled={busy} onClick={()=>void save(false,true)}>Disable and remove restrictions</button></footer></Modal>}
 </div>
}
