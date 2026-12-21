import { useEffect, useState } from "react";
import { Box, Button, Flex, Input, Stack, Text } from "@chakra-ui/react";
import { apiRequest } from "../api";
type Entry=Record<string,unknown>;
export function Logs() {
 const [kind,setKind]=useState<"logs"|"logs/runs">("logs"),[entries,setEntries]=useState<Entry[]>([]),[filter,setFilter]=useState(""),[size,setSize]=useState(20),[page,setPage]=useState(0),[error,setError]=useState(""),[detail,setDetail]=useState<Entry|null>(null);
 const load=()=>apiRequest<Entry[]>(kind).then(v=>{setEntries(v);setError("")}).catch(e=>setError(e.message));
 useEffect(()=>{void load();setPage(0);setDetail(null)},[kind]);
 const filtered=entries.filter(e=>JSON.stringify(e).toLowerCase().includes(filter.toLowerCase()));
 return <Stack gap="3"><Flex gap="2" wrap="wrap">
 {(["logs","logs/runs"] as const).map(k=><Button key={k} variant={kind===k?"solid":"outline"} onClick={()=>setKind(k)}>{k==="logs"?"Application":"Sync runs"}</Button>)}
 <Button variant="outline" onClick={()=>void load()}>Refresh</Button></Flex>
 <Input aria-label="Filter logs" placeholder="Filter logs" value={filter} onChange={e=>{setFilter(e.target.value);setPage(0)}}/>
 <Flex gap="2">{[20,50,100].map(n=><Button key={n} variant={size===n?"solid":"outline"} onClick={()=>{setSize(n);setPage(0)}}>{n}</Button>)}</Flex>
 {error&&<Text role="alert">{error}</Text>}
 {filtered.slice(page*size,(page+1)*size).map((e,i)=><Box key={i} borderBottomWidth="1px" p="2">
 {kind==="logs"?<Text>{String(e.ts)} · {String(e.level)} · {String(e.message)}</Text>:<Button variant="ghost" onClick={async()=>{try{setDetail(await apiRequest<Entry>("runs/"+String(e.id)))}catch(err){setError((err as Error).message)}}}>{String(e.job_id)} · {String(e.status)}</Button>}</Box>)}
 {detail&&<Box borderWidth="1px" p="3"><pre style={{whiteSpace:"pre-wrap",overflowWrap:"anywhere"}}>{JSON.stringify(detail,null,2)}</pre><Button onClick={()=>setDetail(null)}>Close details</Button></Box>}
 <Flex gap="2" align="center"><Button disabled={!page} onClick={()=>setPage(p=>p-1)}>Previous</Button><Text>Page {page+1}</Text><Button disabled={filtered.length<=(page+1)*size} onClick={()=>setPage(p=>p+1)}>Next</Button></Flex>
 </Stack>;
}
