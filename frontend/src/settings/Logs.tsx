import {RefreshButton} from "../RefreshButton";
import {Pagination} from "../Pagination";
import {displayDate} from "../dateFormat";
import {useEffect,useState} from "react";
import {Box,Flex,Input,Stack,Text} from "@chakra-ui/react";
import {apiRequest} from "../api";
import {RunDetails,stampRun} from "../workspace";
import {startSettingsPolling,useSettingsSectionActivity} from "./sectionActivity";
type Entry={ts?:number;start?:number;level?:string;message?:string;status?:string;job_id?:string;id?:string;[key:string]:unknown};
type Item={time:number;type:"events"|"runs";level:string;text:string;id?:string};
export function Logs() {
 const active=useSettingsSectionActivity();
 const [kind,setKind]=useState("all"),[events,setEvents]=useState<Entry[]>([]),[runs,setRuns]=useState<Entry[]>([]),[filter,setFilter]=useState(""),[size,setSize]=useState(20),[page,setPage]=useState(0),[error,setError]=useState(""),[jobs,setJobs]=useState<{id:string;name:string}[]>([]),[clock,setClock]=useState({timezone:"UTC",clock_hours:"24",clock_date:"short"});
 async function load(){try{const [a,b,j,c]=await Promise.all([apiRequest<Entry[]>("logs"),apiRequest<Entry[]>("logs/runs"),apiRequest<{id:string;name:string}[]>("jobs"),apiRequest<{timezone:string;clock_hours:string;clock_date:string}>("settings")]);setClock(c);setEvents(a);setRuns(b);setJobs(j);setError("")}catch(e){setError((e as Error).message)}}
 useEffect(()=>{
  if(!active)return;
  return startSettingsPolling(()=>{void load()},()=>!document.hidden&&!document.querySelector("dialog[open]"));
 },[active]);
 const items:Item[]=[...events.map(e=>({time:e.ts||0,type:"events" as const,level:e.level||"info",text:friendlyEvent(e.message||"",jobs)})),...runs.map(e=>({time:e.start||0,type:"runs" as const,level:e.status||"",text:jobs.find(j=>j.id===e.job_id)?.name||"Deleted sync job",id:e.id}))];
 const filtered=items.filter(e=>(kind==="all"||kind===e.type||kind==="errors"&&["error","interrupted"].includes(e.level))&&(e.text+" "+e.level).toLowerCase().includes(filter.toLowerCase())).sort((a,b)=>b.time-a.time);
 const pages=Math.max(1,Math.ceil(filtered.length/size)),current=Math.min(page,pages-1);
 let day="";
 return <Stack gap="3" className="settings-log-list"><Flex justify="space-between" align="center"><Text className="info-note">Recent application events and completed sync logs.</Text><RefreshButton onClick={()=>void load()}/></Flex>
 <Box className="settings-log-filters"><Box><label>Search<Input placeholder="Search events or runs" value={filter} onChange={e=>{setFilter(e.target.value);setPage(0)}}/></label></Box>
 <Box><label>Type<select value={kind} onChange={e=>{setKind(e.target.value);setPage(0)}}>{[["all","All activity"],["events","Application"],["runs","Sync runs"],["errors","Errors"]].map(([v,l])=><option key={v} value={v}>{l}</option>)}</select></label></Box></Box>
 <Text className="info-note">History is retained for 30 days, up to 2,000 application events and 2,000 completed runs. Lifetime usage totals are preserved.</Text>
 {error&&<Text role="alert">{error}</Text>}
 {filtered.slice(current*size,(current+1)*size).map((e,i)=>{
 const d=new Date(e.time*1000),date=displayDate(d),heading=date!==day;day=date;
 return <Box key={i}>{heading&&<Text fontWeight="bold" mt="3" mb="2">{date}</Text>}
 <Flex align="center" gap="3" borderBottomWidth="1px" py="3"><span className={"settings-log-badge "+(["error","interrupted"].includes(e.level)?"error":e.level==="success"?"success":"")}>{({success:"Succeeded",error:"Failed",analyzed:"Analyzed",cancelled:"Cancelled",interrupted:"Interrupted",info:"Info",warning:"Warning"} as Record<string,string>)[e.level]||e.level}</span>
 <Box flex="1"><Text fontWeight="semibold">{e.text}</Text><Text color="fg.muted" fontSize="sm">{stampRun(e.time,clock.timezone,clock.clock_hours,clock.clock_date)} · {e.type==="runs"?"Sync run":"Application"}</Text></Box>
 {e.id&&<Box marginLeft="auto" className="settings-log-details"><RunDetails id={e.id} label="Details"/></Box>}</Flex></Box>
 })}
 {!filtered.length?<Text>No matching log entries.</Text>:<Pagination size={size} page={current} total={filtered.length} onSize={n=>{setSize(n);setPage(0)}} onPage={setPage}/>}

 </Stack>;
}

export function friendlyEvent(message:string,jobs:{id:string;name:string}[]) {
 const old=message.match(/^Cink(?: Stor)? ([a-f0-9]{8}) (.+)$/i);
 if(!old)return message.replace("Application started","Cink Stor service started.");
 const name=jobs.find(j=>j.id.startsWith(old[1]))?.name||"Deleted sync job";
 const action=old[2].replace("finished: success","completed").replace("finished: error","failed")
  .replace("started sync","sync started").replace("started analysis","analysis started");
 return name+String.fromCharCode(32,183,32)+action;
}
