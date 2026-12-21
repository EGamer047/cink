import { useState } from "react";
import { Button, Stack, Text } from "@chakra-ui/react";
import { apiRequest } from "../api";
const types:[string,string][]=[["success","Sync completed"],["error","Sync or analysis failed"],["analyzed","Analysis completed"],["cancelled","Run cancelled"],["backup_success","Backup completed"],["backup_error","Backup failed"]];
export function NoticeTypes({initial,onSaved}:{initial:string[];onSaved:()=>void}) {
 const [selected,setSelected]=useState(initial),[message,setMessage]=useState("");
 async function save(){
  try{await apiRequest("settings/notification-types","PUT",{types:selected});setMessage("Notification preferences saved.");onSaved()}
  catch(e){setMessage((e as Error).message)}
 }
 return <Stack gap="2"><Text fontWeight="bold">Notification events</Text>
 {types.map(([id,label])=><label key={id}><input type="checkbox" checked={selected.includes(id)} onChange={e=>setSelected(v=>e.target.checked?[...v,id]:v.filter(x=>x!==id))}/> {label}</label>)}
 <Button onClick={()=>void save()}>Save events</Button>{message&&<Text role="status">{message}</Text>}</Stack>;
}
