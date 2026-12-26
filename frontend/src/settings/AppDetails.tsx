import {displayTimestamp} from "../dateFormat";
import {useEffect,useState} from "react";
import {Box,Button,Stack,Text,Heading,Flex} from "@chakra-ui/react";
import {apiRequest} from "../api";
import {AutomationTokens} from "./AutomationTokens";
import {FeatureIcon} from "../FeatureIcon";
import {startSettingsPolling,useSettingsSectionActivity} from "./sectionActivity";
import "./feature-settings.css";
type Details={version?:string;schema_version?:number;records?:Record<string,number>;disk?:{used:number;total:number}};
type Diagnostics={version:string;database_ok:boolean;scheduler_running:boolean;backup_directory_ok:boolean;latest_backup:number|null;mounts:Array<{name:string;available:boolean;free:number|null;total:number|null}>};
function DiagnosticsCard(){
 const [report,setReport]=useState<Diagnostics|null>(null),[error,setError]=useState(""),[busy,setBusy]=useState(false);
 async function check(){setBusy(true);setError("");try{setReport(await apiRequest<Diagnostics>("operations/diagnostics"))}catch(e){setError((e as Error).message)}finally{setBusy(false)}}
 function download(){if(!report)return;const redacted={...report,mounts:report.mounts.map(({available,free,total})=>({available,free,total}))};
  const url=URL.createObjectURL(new Blob([JSON.stringify(redacted,null,2)],{type:"application/json"}));
  const a=document.createElement("a");a.href=url;a.download="cink-diagnostics.json";a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
 }
 const checks=report?[
  ["database","Database",report.database_ok?"Healthy":"Needs attention"],
  ["scheduler","Scheduler",report.scheduler_running?"Running":"Stopped"],
  ["backup","Backup directory",(report.backup_directory_ok?"Accessible":"Unavailable")+" · Latest backup "+(report.latest_backup?displayTimestamp(new Date(report.latest_backup*1000)):"None found")],
  ["storage","Storage",report.mounts.length+" mounted locations"]
 ]:[["database","Database","Local database integrity"],["scheduler","Scheduler","Scheduled job service"],["storage","Storage","Mounted storage availability"],["backup","Backups","Backup directory and latest archive"]];
 return <Card title="System diagnostics"><Text className="info-note">Check local database, scheduler, storage and backup availability. No remote connections are opened.</Text>
 <Box className="diagnostic-grid">{checks.map(([icon,label,value])=><Box className="feature-status" key={icon+label}>
 <span className="feature-symbol" data-kind={icon}><FeatureIcon name={icon}/></span><Box><Text fontWeight="semibold">{label}</Text><Text color="fg.muted" fontSize="sm">{value}</Text></Box></Box>)}</Box>
 {report&&report.mounts.length>0&&<Box className="diagnostic-mounts">{report.mounts.map(m=><Flex key={m.name} justify="space-between" gap="3"><Text>{m.name}</Text><Text color="fg.muted">{m.available?bytes(m.free)+" free":"Unavailable"}</Text></Flex>)}</Box>}
 <Flex gap="2" wrap="wrap"><Button className="primary" disabled={busy} onClick={()=>void check()}>{busy?"Checking…":"Run diagnostics"}</Button>
 <Button variant="outline" disabled={!report} onClick={download}><span className="button-icon"><FeatureIcon name="download"/></span>Export redacted report</Button></Flex>
 {error&&<Text role="alert">{error}</Text>}
 </Card>
}
type Metrics={cpu_percent?:number|null;cpu_cores?:number;memory_bytes?:number|null;memory_limit?:number|null;memory_raw_bytes?:number|null;memory_file_cache_bytes?:number|null;process_memory_bytes?:number|null;network_received_per_second?:number|null;network_sent_per_second?:number|null;platform?:string;architecture?:string;python?:string;uptime_seconds?:number};
function bytes(n:number|null|undefined){if(n==null)return "Unavailable";const units=["B","KiB","MiB","GiB","TiB"];let i=0;while(n>=1024&&i<units.length-1){n/=1024;i++}return n.toFixed(i?1:0)+" "+units[i]}
const metricIcons:Record<string,string>={
 CPU:"M7 7h10v10H7zM9 2v5m6-5v5M9 17v5m6-5v5M2 9h5m-5 6h5m10-6h5m-5 6h5",
 Memory:"M4 4h16v16H4zM8 8h8v8H8z",
 Download:"M12 3v12m-5-5 5 5 5-5M4 20h16",
 Upload:"M12 16V4m-5 5 5-5 5 5M4 20h16"
};
const metricColors:Record<string,string>={CPU:"var(--purple)",Memory:"var(--blue)",Download:"var(--cink-accent)",Upload:"var(--gold)"};
const cardIcons:Record<string,string>={"Cink Stor":"details","Install Cink Stor":"download","System resources":"activity",Updates:"restore","System diagnostics":"review"};
function Card({title,children}:{title:string;children:React.ReactNode}){return <Box className="app-details-card" borderWidth="1px" rounded="lg" p="4"><Stack gap="3">
 <Heading size="md" className="app-details-card-title"><span className="app-details-icon"><FeatureIcon name={cardIcons[title]}/></span>{title}</Heading>{children}</Stack></Box>}
type UpdateResult={installed:string;latest:string;update_available:boolean;image:string|null};
function UpdatesCard(){
 const [result,setResult]=useState<UpdateResult|null>(null),[error,setError]=useState(""),[busy,setBusy]=useState(false);
 async function check(){
  setBusy(true);setError("");setResult(null);
  try{setResult(await apiRequest<UpdateResult>("settings/check-updates","POST"))}
  catch(e){setError((e as Error).message)}finally{setBusy(false)}
 }
 return <Card title="Updates"><Text className="info-note">Check for a newer Cink Stor release. Manage container updates in Dockhand or your Docker manager.</Text>
 <Flex gap="2" wrap="wrap"><Button variant="outline" disabled={busy} onClick={()=>void check()}>{busy?"Checking…":"Check for updates"}</Button>
 <Button asChild variant="outline" className="view-changelog-button"><a href="#changelog">View changelog</a></Button></Flex>
 {error&&<Text role="alert">{error}</Text>}
 {result&&<Box role="status"><Text>Installed {result.installed} · Latest {result.latest}</Text>
 <Text>{result.update_available?"Update available":"No newer release available"}</Text>
 {result.update_available&&<Box mt="2">
 <Text className="info-note">In Dockhand, check the container for updates, then update it. Keep the existing volumes and settings. Back up Cink Stor and finish active transfers first.</Text>
 {result.image&&<Box mt="2"><Text className="info-note">For automatic image checks, configure your manager to use</Text>
 <Text as="code" overflowWrap="anywhere">{result.image.split("@")[0]}:latest</Text>
 <Text fontSize="sm" mt="2">Verified release image</Text><Text as="code" overflowWrap="anywhere">{result.image}</Text></Box>}</Box>}
 </Box>}</Card>
}
export function AppDetails() {
 const [details,setDetails]=useState<Details>({}),[metrics,setMetrics]=useState<Metrics>({}),[message,setMessage]=useState("");
 const active=useSettingsSectionActivity();
 useEffect(()=>{
  if(!active)return;
  void apiRequest<Details>("settings/details").then(setDetails).catch(e=>setMessage(e.message));
  const load=()=>void apiRequest<Metrics>("settings/resources").then(setMetrics).catch(e=>setMessage(e.message));
  return startSettingsPolling(load);
 },[active]);

 return <Stack gap="4" className="app-details-cards">
 {message&&<Text role="alert">{message}</Text>}
 <Card title="Cink Stor"><Text className="app-version">Version {details.version||"…"} · Schema {details.schema_version||"…"}</Text><Text color="fg.muted">{details.records?Object.entries(details.records).map(([k,v])=>v+" "+k).join(" · "):"Loading application details…"}</Text></Card>
 <Card title="Install Cink Stor"><Text className="info-note">Use your browser's install option on a trusted HTTPS address. On iPhone or iPad, use Share → Add to Home Screen.</Text><Button alignSelf="start" data-install-pwa hidden>Install app</Button></Card>
 <Card title="System resources"><Box className="app-resource-grid" display="grid" gap="3">{[
 ["CPU",metrics.cpu_percent==null?"Sampling…":metrics.cpu_percent.toFixed(1)+"%"],
 ["Memory",bytes(metrics.memory_bytes)],["Download",bytes(metrics.network_received_per_second)+"/s"],["Upload",bytes(metrics.network_sent_per_second)+"/s"]
 ].map(([label,value])=><Box className="settings-resource-card" style={{"--metric-color":metricColors[label]} as React.CSSProperties} borderWidth="1px" rounded="lg" p="3" key={label}><Text color="fg.muted" fontSize="sm">{label}</Text><Flex align="center" gap="3"><span className="settings-metric-icon" style={{color:metricColors[label]}}><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><path d={metricIcons[label]}/></svg></span><Text fontSize="xl" fontWeight="bold">{value}</Text></Flex>
 <Text color="fg.muted" fontSize="xs">{label==="CPU"?String(metrics.cpu_cores??"—")+" available cores":label==="Memory"?(metrics.memory_limit?"of "+bytes(metrics.memory_limit):"Working set"):""}</Text></Box>)}</Box>
 {metrics.memory_raw_bytes!=null&&<Text fontSize="sm" color="fg.muted">Container total {bytes(metrics.memory_raw_bytes)} · File cache {bytes(metrics.memory_file_cache_bytes)} · Process RSS {bytes(metrics.process_memory_bytes)}</Text>}
 <Text color="fg.muted">{metrics.platform} · {metrics.architecture} · Python {metrics.python} · Uptime {Math.floor((metrics.uptime_seconds||0)/3600)}h {Math.floor((metrics.uptime_seconds||0)/60)%60}m</Text>
 {details.disk&&<Text>Data disk {bytes(details.disk.used)} used of {bytes(details.disk.total)}</Text>}</Card>
 <UpdatesCard/>
 <DiagnosticsCard/>
 <AutomationTokens/>
 </Stack>;
}
