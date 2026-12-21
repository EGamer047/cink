import {useEffect,useState} from "react";
import {Box,Button,Stack,Text,Heading,Flex} from "@chakra-ui/react";
import {apiRequest} from "../api";
import {RecoveryControls} from "./RecoveryControls";
type Details={version?:string;schema_version?:number;records?:Record<string,number>;disk?:{used:number;total:number}};
type Metrics={cpu_percent?:number|null;cpu_cores?:number;memory_bytes?:number|null;memory_limit?:number|null;memory_raw_bytes?:number|null;memory_file_cache_bytes?:number|null;process_memory_bytes?:number|null;network_received_per_second?:number|null;network_sent_per_second?:number|null;platform?:string;architecture?:string;python?:string;uptime_seconds?:number};
function bytes(n:number|null|undefined){if(n==null)return "Unavailable";const units=["B","KiB","MiB","GiB","TiB"];let i=0;while(n>=1024&&i<units.length-1){n/=1024;i++}return n.toFixed(i?1:0)+" "+units[i]}
const metricIcons:Record<string,string>={
 CPU:"M7 7h10v10H7zM9 2v5m6-5v5M9 17v5m6-5v5M2 9h5m-5 6h5m10-6h5m-5 6h5",
 Memory:"M4 4h16v16H4zM8 8h8v8H8z",
 Download:"M12 3v12m-5-5 5 5 5-5M4 20h16",
 Upload:"M12 16V4m-5 5 5-5 5 5M4 20h16"
};
const metricColors:Record<string,string>={CPU:"#b299ff",Memory:"#75b2ff",Download:"#54dcba",Upload:"#f7bd67"};
function Card({title,children}:{title:string;children:React.ReactNode}){return <Box borderWidth="1px" rounded="lg" p="4"><Stack gap="3"><Heading size="md">{title}</Heading>{children}</Stack></Box>}
export function AppDetails({critical=true,mfa=false,clock}:{critical?:boolean;mfa?:boolean;clock?:{timezone?:string;clock_hours?:string;clock_date?:string}}) {
 const [details,setDetails]=useState<Details>({}),[metrics,setMetrics]=useState<Metrics>({}),[message,setMessage]=useState("");
 useEffect(()=>{
  void apiRequest<Details>("settings/details").then(setDetails).catch(e=>setMessage(e.message));
  const load=()=>void apiRequest<Metrics>("settings/resources").then(setMetrics).catch(e=>setMessage(e.message));
  load();const timer=setInterval(load,5000);return()=>clearInterval(timer);
 },[]);
 async function check(){try{const result=await apiRequest<Record<string,unknown>>("settings/check-updates","POST");setMessage(result.error?String(result.error):"Installed "+String(result.installed||"Unknown")+" · Latest "+String(result.latest||"Unknown")+" · "+(result.update_available?"Update available. Update the container through your Docker manager or deployment process.":"Up to date"))}catch(e){setMessage((e as Error).message)}}
 return <Stack gap="4">
 <Card title="Cink"><Text>Version {details.version||"…"} · Schema {details.schema_version||"…"}</Text><Text color="fg.muted">{details.records?Object.entries(details.records).map(([k,v])=>v+" "+k).join(" · "):"Loading application details…"}</Text></Card>
 <Card title="Install Cink"><Text>Use your browser's install option on a trusted HTTPS address. On iPhone or iPad, use Share → Add to Home Screen.</Text><Button alignSelf="start" data-install-pwa hidden>Install app</Button></Card>
 <Card title="System resources"><Box display="grid" gridTemplateColumns="repeat(auto-fit,minmax(155px,1fr))" gap="3">{[
 ["CPU",metrics.cpu_percent==null?"Sampling…":metrics.cpu_percent.toFixed(1)+"%"],
 ["Memory",bytes(metrics.memory_bytes)],["Download",bytes(metrics.network_received_per_second)+"/s"],["Upload",bytes(metrics.network_sent_per_second)+"/s"]
 ].map(([label,value])=><Box className="settings-resource-card" style={{"--metric-color":metricColors[label]} as React.CSSProperties} borderWidth="1px" rounded="lg" p="3" key={label}><Text color="fg.muted" fontSize="sm">{label}</Text><Flex align="center" gap="3"><span className="settings-metric-icon" style={{color:metricColors[label]}}><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><path d={metricIcons[label]}/></svg></span><Text fontSize="xl" fontWeight="bold">{value}</Text></Flex>
 <Text color="fg.muted" fontSize="xs">{label==="CPU"?String(metrics.cpu_cores??"—")+" available cores":label==="Memory"?(metrics.memory_limit?"of "+bytes(metrics.memory_limit):"Working set"):""}</Text></Box>)}</Box>
 {metrics.memory_raw_bytes!=null&&<Text fontSize="sm" color="fg.muted">Container total {bytes(metrics.memory_raw_bytes)} · File cache {bytes(metrics.memory_file_cache_bytes)} · Process RSS {bytes(metrics.process_memory_bytes)}</Text>}
 <Text color="fg.muted">{metrics.platform} · {metrics.architecture} · Python {metrics.python} · Uptime {Math.floor((metrics.uptime_seconds||0)/3600)}h {Math.floor((metrics.uptime_seconds||0)/60)%60}m</Text>
 {details.disk&&<Text>Data disk {bytes(details.disk.used)} used of {bytes(details.disk.total)}</Text>}</Card>
 <Card title="Updates"><Text>Check whether a newer version is available. Update the container through your Docker manager or deployment process.</Text>
 <Flex gap="2" wrap="wrap"><Button variant="outline" onClick={()=>void check()}>Check for updates</Button><Button asChild variant="outline"><a href="#changelog">View changelog</a></Button></Flex>{message&&<Text role="status">{message}</Text>}</Card>
 <Card title="Database recovery"><RecoveryControls recoveryOnly critical={critical} mfa={mfa} clock={clock}/></Card>
 </Stack>;
}
