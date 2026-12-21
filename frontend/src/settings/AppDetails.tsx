import { useEffect, useState } from "react";
import { Button, Stack, Text, Heading } from "@chakra-ui/react";
import { apiRequest } from "../api";
export function AppDetails() {
 const [details,setDetails]=useState<Record<string,unknown>>({}),[releases,setReleases]=useState<Record<string,unknown>[]>([]),[message,setMessage]=useState("");
 useEffect(()=>{
  apiRequest<Record<string,unknown>>("settings/details").then(setDetails).catch(e=>setMessage(e.message));
  apiRequest<{releases:Record<string,unknown>[]}>("changelog").then(d=>setReleases(d.releases||[])).catch(e=>setMessage(e.message));
 },[]);
 async function check() {try{const result=await apiRequest("settings/check-updates","POST");setMessage(JSON.stringify(result))}catch(e){setMessage((e as Error).message)}}
 return <Stack gap="3"><pre style={{overflow:"auto"}}>{JSON.stringify(details,null,2)}</pre>
 <Button variant="outline" onClick={()=>void check()}>Check for updates</Button>
 <Button variant="outline" data-install-pwa hidden>Install Cink</Button>
 {message&&<Text role="status">{message}</Text>}
 <Heading size="md">Release notes</Heading>{releases.map((r,i)=><details key={i}><summary>{String(r.version||"Release")}</summary><pre style={{whiteSpace:"pre-wrap"}}>{JSON.stringify(r,null,2)}</pre></details>)}
 </Stack>;
}
