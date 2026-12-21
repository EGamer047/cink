import { useState } from "react";
import { Box, Button, Input, Stack, Text, NativeSelect } from "@chakra-ui/react";
import { apiRequest } from "../api";
import { prepareSource } from "./sourceSecurity";

export function InlineSource({onCreated}:{onCreated:(id:string)=>void}) {
 const [open,setOpen]=useState(false),[error,setError]=useState("");
 const [form,setForm]=useState({name:"",protocol:"sftp",host:"",username:"",password:"",path:"/",verify_tls:true});
 async function save() {
  try {
   const result=await apiRequest<{id:string}>("connections","POST",await prepareSource(form));
   setForm({name:"",protocol:"sftp",host:"",username:"",password:"",path:"/",verify_tls:true});
   setOpen(false);setError("");onCreated(result.id);
  } catch(e){setError((e as Error).message)}
 }
 return <Box><Button type="button" size="sm" variant="outline" onClick={()=>setOpen(!open)}>Add remote source</Button>
 {open&&<Stack borderWidth="1px" rounded="lg" p="3" mt="2" gap="2">
 {(["name","host","username","password","path"] as const).map(k=><Box key={k}><Text>{k}</Text><Input aria-label={k} type={k==="password"?"password":"text"} autoComplete={k==="password"?"new-password":"off"} value={form[k]} onChange={e=>setForm({...form,[k]:e.target.value})}/></Box>)}
 <NativeSelect.Root><NativeSelect.Field aria-label="Protocol" value={form.protocol} onChange={e=>setForm({...form,protocol:e.target.value})}>{["sftp","ftp","ftps","webdav","smb"].map(v=><option key={v}>{v}</option>)}</NativeSelect.Field><NativeSelect.Indicator/></NativeSelect.Root>
 <label><input type="checkbox" checked={form.verify_tls} onChange={e=>setForm({...form,verify_tls:e.target.checked})}/> Verify TLS</label>
 {error&&<Text role="alert">{error}</Text>}
 <Button type="button" onClick={()=>void save()}>Save source</Button><Button type="button" variant="outline" onClick={()=>{setOpen(false);setError("");setForm({...form,password:""})}}>Cancel</Button>
 </Stack>}</Box>;
}
