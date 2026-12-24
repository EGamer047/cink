import {useState} from "react";
import {apiRequest} from "../api";
import {Modal} from "../Modal";
import {Switch} from "./SettingFields";
import {notify} from "../notifications";
export function ResourceAccessSetting({enabled}:{enabled:boolean}) {
 const [value,setValue]=useState(enabled),[confirm,setConfirm]=useState(false),[busy,setBusy]=useState(false);
 async function save(next:boolean,wipe=false){
  setBusy(true);
  try{const result=await apiRequest<{enabled:boolean}>("settings/resource-access","PUT",{enabled:next,confirm_wipe:wipe});
   setValue(result.enabled);setConfirm(false);window.dispatchEvent(new Event("cink-settings-change"));notify("Resource access setting saved.");
  }catch(e){notify((e as Error).message,"error")}finally{setBusy(false)}
 }
 return <div className="box controls-box"><b>Resource access controls</b>
  <Switch checked={value} onChange={v=>{if(!v)setConfirm(true);else void save(true)}}>Enable resource access controls</Switch>
  <small>Restrict access to sync jobs, directories, sources and mounted storage.</small>
  {confirm&&<Modal title="Disable resource access controls?" onClose={()=>setConfirm(false)}><p>Disabling permanently removes all resource access restrictions. This cannot be undone.</p><footer><button onClick={()=>setConfirm(false)}>Cancel</button><button className="bad" disabled={busy} onClick={()=>void save(false,true)}>Disable and remove restrictions</button></footer></Modal>}
 </div>
}
