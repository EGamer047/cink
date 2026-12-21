import { apiRequest } from "../api"
import { SyncEditor } from "./SyncEditor"
import { NotificationHistory, notify } from "../notifications"
import { DashboardCharts } from "./DashboardCharts"
import { useEffect, useRef, useState, type ReactNode } from "react"
import { Box, Button, Flex, Heading, Text, Stack, SimpleGrid, Badge, Link, HStack } from "@chakra-ui/react"

type Job = { id:string; name:string; enabled:boolean; sync_mode?:string; delete_extras?:boolean; next_run?:string; interval?:number; [key:string]:unknown }
type Run = { id:string; job_id:string; status:string; start:number|string }
type Status = { active:string[]; progress:Record<string,Record<string,unknown>>; timezone:string; traffic:number[] }
type DashboardData = { totals:Record<string,number>; buckets:Array<Record<string,number|string>>; files:number; skipped:number; recent:Run[] }
const pages = [["dashboard","Dashboard"],["sync","Sync operations"],["directories","Directories"],["sources","Sync sources"],["files","File manager"],["settings","Settings"]]
const icons:Record<string,string>={
 dashboard:"M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z",
 sync:"M21 10a9 9 0 0 0-16-4L3 9m0-6v6h6M3 14a9 9 0 0 0 16 4l2-3m0 6v-6h-6",
 directories:"M3 5h7l2 3h9v12H3zM3 11h18",
 sources:"M6 18a5 5 0 0 1 0-10 7 7 0 0 1 13 2 4 4 0 0 1 0 8H6",
 files:"M3 6h7l2 3h9v11H3zM7 14h10",
 settings:"M3 6h6m4 0h8M3 18h10m4 0h4M9 4h4v4H9zM13 16h4v4h-4z"
};
const request = apiRequest
export function WorkspaceShell({children,enabledPages=[]}:{children:ReactNode;enabledPages?:string[]}) {
 const [open,setOpen]=useState(false)
 const current=location.pathname.split("/")[2]||"dashboard"
 return <Flex minH="100vh" bg="bg" color="fg" direction={{base:"column",md:"row"}}>
  <Box as="aside" w={{base:"full",md:"240px"}} flexShrink={0} borderRightWidth="1px" borderColor="border" p="4" position={{md:"sticky"}} top="0" h={{md:"100vh"}}>
   <Flex align="center" gap="3" justify="space-between"><HStack><img src="/static/cink.svg" width="38" alt=""/><Heading size="lg">Cink</Heading></HStack><Button display={{md:"none"}} onClick={()=>setOpen(!open)} aria-expanded={open}>Menu</Button></Flex>
   <Stack as="nav" aria-label="Workspace" mt="6" display={{base:open?"flex":"none",md:"flex"}} gap="1">
    {pages.map(([id,label])=><Link key={id} href={enabledPages.includes(id)?"/ui/"+id:"/?ui=legacy#"+id} p="3" borderRadius="md" display="flex" gap="3" alignItems="center" bg={current===id?"bg.emphasized":"transparent"} fontWeight={current===id?"semibold":"normal"} aria-current={current===id?"page":undefined}>
     <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round"><path d={icons[id]}/></svg>{label}</Link>)}
   </Stack>
   <Link href={"/?ui=legacy#"+current+(current==="settings"&&location.hash?"/"+(location.hash==="#security"?"profile":location.hash.slice(1)):"")} display="inline-block" mt="6" fontSize="sm">Open legacy version</Link>
  </Box>
  <Box as="main" flex="1" minW="0" p={{base:"4",md:"6",lg:"8"}}><Heading size="2xl" mb="6">{pages.find(p=>p[0]===current)?.[1]}</Heading><NotificationHistory/>{children}</Box>
 </Flex>
}
function Card({children}:{children:ReactNode}) {return <Box borderWidth="1px" borderColor="border" borderRadius="xl" p="5" bg="bg.panel">{children}</Box>}
function useWorkspace() {
 const [jobs,setJobs]=useState<Job[]>([]),[status,setStatus]=useState<Status>({active:[],progress:{},timezone:"UTC",traffic:[]}),[error,setError]=useState("")
 const refresh=()=>Promise.all([request<Job[]>("jobs"),request<Status>("status")]).then(([j,s])=>{setJobs(j);setStatus(s);setError("")}).catch(e=>setError(e.message))
 useEffect(()=>{void refresh();const t=setInterval(()=>void refresh(),5000);return()=>clearInterval(t)},[])
 async function action(job:Job,kind:string) {
  if(["cancel","delete","reset"].includes(kind)||(kind==="run"||kind==="toggle"&&!job.enabled)&&job.delete_extras) {
   if(!window.confirm(job.delete_extras&&(kind==="run"||kind==="toggle")?"Mirror may move destination-only files to trash. Continue?":kind+" "+job.name+"?"))return
  }
  try{
   if(kind==="toggle")await request("jobs/"+job.id,"PUT",{...job,enabled:!job.enabled})
   else if(kind==="delete")await request("jobs/"+job.id,"DELETE")
   else await request("jobs/"+job.id+"/"+(kind==="analyze"?"run?analyze=true":kind),"POST")
   notify("Sync job action requested: "+kind+".");await refresh()
  }catch(e){setError((e as Error).message);notify("Sync job action failed.","error")}
 }
 return {jobs,status,error,action,refresh}
}
function Actions({job,active,action}:{job:Job;active:boolean;action:(j:Job,k:string)=>Promise<void>}) {
 return <Flex gap="2" wrap="wrap">{(active?[["cancel","Stop"]]:[["run","Sync now"],["analyze","Analyze"],...(job.cron||job.interval?[["toggle",job.enabled?"Pause schedule":"Enable schedule"]]:[])]).map(([k,label])=><Button key={k} size="sm" variant="outline" onClick={()=>void action(job,k)}>{label}</Button>)}</Flex>
}
export function Dashboard() {
 const {jobs,status,error,action}=useWorkspace()
 const [period,setPeriod]=useState<"today"|"week">("today"),[data,setData]=useState<DashboardData|null>(null),[failure,setFailure]=useState("")
 useEffect(()=>{let live=true;const load=()=>request<DashboardData>("dashboard?period="+period).then(d=>{if(live){setData(d);setFailure("")}}).catch(e=>{if(live)setFailure(e.message)});void load();const t=setInterval(()=>void load(),10000);return()=>{live=false;clearInterval(t)}},[period])
 return <Stack gap="5">
  {(error||failure)&&<Text color="fg.error" role="alert">{error||failure}</Text>}
  <Flex justify="space-between" align="center" wrap="wrap" gap="3"><Box><Heading size="lg">Sync overview</Heading><Text color="fg.muted">{status.timezone} · By start time</Text></Box>
  <HStack>{(["today","week"] as const).map(p=><Button key={p} size="sm" variant={period===p?"solid":"outline"} onClick={()=>setPeriod(p)}>{p==="today"?"Today":"7 days"}</Button>)}</HStack></Flex>
  <SimpleGrid columns={{base:2,lg:4}} gap="4">{[["Sync jobs",jobs.length],["In progress",status.active.length],["Succeeded",data?.totals.success??0],["Failed",data?.totals.error??0]].map(([label,n])=><Card key={label}><Text color="fg.muted">{label}</Text><Heading size="2xl">{n}</Heading></Card>)}</SimpleGrid>
  <ResourceMetrics traffic={status.traffic}/>
  <SimpleGrid columns={{base:1,lg:2}} gap="4">
   <DashboardCharts buckets={data?.buckets??[]} totals={data?.totals??{}} files={data?.files??0} skipped={data?.skipped??0} weekly={period==="week"}/>
</SimpleGrid>
  <Card><Heading size="md" mb="4">In progress</Heading>{jobs.filter(j=>status.active.includes(j.id)).map(j=><Box key={j.id} mb="3"><Text fontWeight="semibold">{j.name}</Text><Text color="fg.muted">{String(status.progress[j.id]?.phase??"Running")}</Text><Actions job={j} active action={action}/></Box>)}{!status.active.length&&<Text color="fg.muted">No active syncs.</Text>}</Card>
  <Card><Heading size="md" mb="4">Recent activity</Heading>{data?.recent?.map(r=><Flex key={r.id} justify="space-between" py="2"><RunDetails id={r.id} label={jobs.find(j=>j.id===r.job_id)?.name??r.job_id}/><Badge>{r.status}</Badge></Flex>)}</Card>
  <Card><Heading size="md" mb="4">Sync jobs</Heading>{jobs.map(j=><Box key={j.id} py="3"><Text fontWeight="semibold">{j.name}</Text><Actions job={j} active={status.active.includes(j.id)} action={action}/></Box>)}</Card>
 </Stack>
}
export function SyncPage() {
 const {jobs,status,error,action,refresh}=useWorkspace()
 const [editor,setEditor]=useState<Job|null|undefined>(undefined)
 return <Stack gap="4">{error&&<Text role="alert" color="fg.error">{error}</Text>}
 <Button alignSelf="start" onClick={()=>setEditor(null)}>New sync job</Button>
 {editor!==undefined&&<SyncEditor key={editor?.id??"new"} job={editor} onClose={()=>setEditor(undefined)} onSaved={()=>void refresh()}/>}
 {jobs.map(j=><Card key={j.id}><Flex justify="space-between" align="center" mb="3"><Heading size="lg">{j.name}</Heading><Badge>{status.active.includes(j.id)?"In progress":"Idle"}</Badge></Flex>
 <Text mb="3">{j.sync_mode==="two_way"?"Two-way":j.delete_extras?"Mirror":"One-way"}{j.next_run?" · Next "+j.next_run:""}</Text>
 <Actions job={j} active={status.active.includes(j.id)} action={action}/>
 <Button mt="2" size="sm" variant="outline" disabled={status.active.includes(j.id)} onClick={()=>setEditor(j)}>Edit</Button>
 <Flex gap="2" mt="3" wrap="wrap">{[["duplicate","Duplicate"],["reset","Reset state"],["delete","Delete"]].map(([k,l])=><Button key={k} size="sm" variant="ghost" onClick={()=>void action(j,k)}>{l}</Button>)}</Flex></Card>)}
 {!jobs.length&&<Text color="fg.muted">No sync jobs yet.</Text>}</Stack>
}


function bytes(n:number|null|undefined) {
 if(n==null)return "Unavailable"
 const units=["B","KiB","MiB","GiB","TiB"]
 let i=0
 while(n>=1024&&i<units.length-1){n/=1024;i++}
 return n.toFixed(i?1:0)+" "+units[i]
}
function ResourceMetrics({traffic}:{traffic:number[]}) {
 const [metrics,setMetrics]=useState<Record<string,number|null>|null>(null)
 const [error,setError]=useState("")
 useEffect(()=>{let live=true;const load=()=>request<Record<string,number|null>>("settings/resources").then(m=>{if(live){setMetrics(m);setError("")}}).catch(e=>{if(live)setError(e.message)});void load();const timer=setInterval(()=>void load(),5000);return()=>{live=false;clearInterval(timer)}},[])
 const rates=traffic.map((_,i)=>traffic.slice(Math.max(0,i-4),i+1).reduce((a,b)=>a+b,0)/Math.min(5,i+1))
 const max=Math.max(1,...rates)
 const points=rates.map((v,i)=>[100*i/Math.max(1,rates.length-1),95-85*v/max].join(",")).join(" ")
 return <Stack gap="4"><Card><Flex justify="space-between" align="center"><Box><Heading size="md">Transfer speed</Heading><Text color="fg.muted">Sync payloads · 5-second average</Text></Box><Text>{bytes(rates[rates.length-1]??0)}/s</Text></Flex>
 <svg viewBox="0 0 100 100" preserveAspectRatio="none" role="img" aria-label="Transfer speed over the last 60 seconds" style={{width:"100%",height:100}}><path d="M0 10H100 M0 52H100 M0 95H100" stroke="currentColor" opacity=".15" fill="none"/><polyline points={points} stroke="#38b2ac" strokeWidth="2" vectorEffect="non-scaling-stroke" fill="none"/></svg></Card>
 <Card><Heading size="md" mb="3">Resources</Heading>{error&&<Text role="alert">{error}</Text>}
 <SimpleGrid columns={{base:2,lg:4}} gap="3">{[["CPU",metrics?.cpu_percent==null?"Unavailable":metrics.cpu_percent.toFixed(1)+"%"],["Memory",bytes(metrics?.memory_bytes)],["Receive",bytes(metrics?.network_received_per_second)+"/s"],["Send",bytes(metrics?.network_sent_per_second)+"/s"]].map(([label,value])=><Box key={label}><Text color="fg.muted">{label}</Text><Text fontWeight="semibold">{value}</Text></Box>)}</SimpleGrid></Card></Stack>
}


function RunDetails({id,label}:{id:string;label:string}) {
 const dialog=useRef<HTMLDialogElement>(null)
 const [run,setRun]=useState<Record<string,unknown>|null>(null)
 const [error,setError]=useState("")
 async function open(){
  setRun(null);setError("");dialog.current?.showModal()
  try{setRun(await request<Record<string,unknown>>("runs/"+encodeURIComponent(id)))}catch(e){setError((e as Error).message)}
 }
 return <><Button variant="ghost" size="sm" onClick={()=>void open()}>{label}</Button>
 <dialog ref={dialog} style={{maxWidth:"min(90vw, 650px)",padding:24,borderRadius:12}}>
 <Heading size="lg" mb="3">Run details</Heading>{error?<Text role="alert">{error}</Text>:run?<Stack gap="2">{["status","start","end","summary"].map(k=><Box key={k}><Text fontWeight="semibold">{k}</Text><Text whiteSpace="pre-wrap" overflowWrap="anywhere">{typeof run[k]==="object"?JSON.stringify(run[k],null,2):String(run[k]??"Unavailable")}</Text></Box>)}</Stack>:<Text>Loading…</Text>}
 <Button mt="4" onClick={()=>dialog.current?.close()}>Close</Button></dialog></>
}

