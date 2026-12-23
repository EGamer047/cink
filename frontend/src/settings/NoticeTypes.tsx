import {waitForOperation} from "../files/sourceRequest";
import {notify} from "../notifications";
import { useEffect, useState } from "react";
import { Button, Stack, Text } from "@chakra-ui/react";
import { apiRequest } from "../api";
const types:[string,string][]=[["success","Sync completed"],["error","Sync or analysis failed"],["analyzed","Analysis completed"],["cancelled","Run cancelled"],["backup_success","Backup completed"],["backup_error","Backup failed"]];
export function NoticeTypes({initial,onSaved}:{initial:string[];onSaved:()=>void}) {
 const [selected,setSelected]=useState(initial),[message,setMessage]=useState("");
 useEffect(()=>setSelected(initial),[initial]);
 async function save(){
  try{await waitForOperation(()=>apiRequest("settings/notification-types","PUT",{types:selected}));setMessage("");notify("Notification preferences saved.");onSaved()}
  catch(e){setMessage((e as Error).message)}
 }
 return <Stack className="notice-types-form" gap="0">
 {types.map(([id,label])=><label key={id}><input type="checkbox" checked={selected.includes(id)} onChange={e=>setSelected(v=>e.target.checked?[...v,id]:v.filter(x=>x!==id))}/> {label}</label>)}
 <Button className="primary" alignSelf="start" onClick={()=>void save()}>Save notification types</Button>{message&&<Text role="status">{message}</Text>}</Stack>;
}
