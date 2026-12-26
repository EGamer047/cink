import {Pagination} from "../Pagination";
import {RefreshButton} from "../RefreshButton";
import {displayTimestamp} from "../dateFormat";
import {waitForOperation} from "../files/sourceRequest";
import {notify} from "../notifications";
import {PasswordField,Switch} from "./SettingFields";
import {useState,useEffect} from "react";
import {Box,Button,Text,Stack,Flex,Input,Heading} from "@chakra-ui/react";
import {apiRequest} from "../api";
import {NoticeTypes} from "./NoticeTypes";
import {FeatureIcon} from "../FeatureIcon";
import "./feature-settings.css";
const EMPTY_TYPES:string[]=[];
function deliveryLabel(value:string){return value.replace(/[_:-]+/g," ").replace(/\b\w/g,c=>c.toUpperCase())}
function DeliveryHistory(){
 const [rows,setRows]=useState<Array<{ts:number;provider:string;event:string;status:string;attempts:number}>>([]);
 const [size,setSize]=useState(20),[page,setPage]=useState(0),[total,setTotal]=useState(0);
 const [error,setError]=useState("");
 const [loading,setLoading]=useState(true);
 async function load(){setLoading(true);setError("");try{const result=await apiRequest<{items:typeof rows;total:number}|typeof rows>("settings/notification-deliveries?limit="+size+"&page="+page);if(Array.isArray(result)){const legacy=await apiRequest<typeof rows>("settings/notification-deliveries?limit=100");setRows(legacy.slice(page*size,(page+1)*size));setTotal(legacy.length)}else{setRows(result.items);setTotal(result.total)}}catch(e){setError((e as Error).message)}finally{setLoading(false)}}
 useEffect(()=>{void load()},[size,page]);
 return <Box className="delivery-history" borderWidth="1px" rounded="lg" p="4"><Flex className="delivery-history-heading" justify="space-between" align="center" gap="3"><Heading size="md">Delivery history</Heading>
 <RefreshButton onClick={()=>void load()} disabled={loading}/></Flex>{error&&<Text role="alert" color="fg.error">{error}</Text>}
 {loading?<Text role="status">Loading delivery history…</Text>:error?null:rows.length?<Stack gap="2" className="settings-log-list">{rows.map((r,i)=><Flex key={i} className="delivery-row" gap="3" align="center" wrap="wrap" borderWidth="1px" rounded="lg" p="3">
 <span className={"feature-symbol delivery-symbol "+(r.status==="delivered"||r.status==="success"?"success":"error")}><FeatureIcon name={r.status==="delivered"||r.status==="success"?"check":"alert"}/></span>
 <Box flex="1" minWidth="0" className="delivery-description"><Text fontWeight="semibold">{deliveryLabel(r.provider)} · {deliveryLabel(r.event)} event</Text><Text color="fg.muted" fontSize="sm">{displayTimestamp(new Date(r.ts*1000))} · {r.attempts} {r.attempts===1?"attempt":"attempts"}</Text></Box>
 <span className={"settings-log-badge "+(r.status==="delivered"||r.status==="success"?"success":r.status==="error"||r.status==="failed"?"error":"")}>{deliveryLabel(r.status)}</span>
 </Flex>)}</Stack>:<Text mt="3" color="fg.muted">No deliveries recorded.</Text>}
 {!loading&&!error&&total>0&&<Pagination size={size} page={page} total={total} onSize={n=>{setSize(n);setPage(0)}} onPage={setPage}/>}
 </Box>
}
type Config={enabled?:boolean;configured?:boolean;target?:string;url?:string};
function Integration({provider,config,onSaved}:{provider:"telegram"|"gotify";config:Config;onSaved:()=>void}) {
 const [enabled,setEnabled]=useState(!!config.enabled),[target,setTarget]=useState(config.target||""),[url,setUrl]=useState(config.url||""),[token,setToken]=useState(""),[message,setMessage]=useState("");
 useEffect(()=>{setEnabled(!!config.enabled);setTarget(config.target||"");setUrl(config.url||"");setToken("")},[config]);
 async function act(test:boolean) {
  try{await waitForOperation(()=>apiRequest("settings/notifications/"+provider+(test?"/test":""),test?"POST":"PUT",test?{}:{enabled,target,url,token}));setMessage("");notify(test?"Test notification sent.":"Integration saved.");if(!test)onSaved()}catch(e){setMessage((e as Error).message)}
 }
 return <Box as="form" className="box notice-form" onSubmit={e=>{e.preventDefault();void act(false)}}><Stack gap="3">
 <Flex justify="space-between"><Heading size="md">{provider==="telegram"?"Telegram":"Gotify"}</Heading><Text color="fg.muted">{config.configured?"Token saved":"Not configured"}</Text></Flex>
 <Switch checked={enabled} onChange={setEnabled}>Enable integration</Switch>
 <Text>{provider==="telegram"?"Create a bot with BotFather, start a chat with it, and enter the bot token and destination chat ID.":"Create an application in Gotify and copy its application token."} <a href={provider==="telegram"?"https://core.telegram.org/bots/tutorial":"https://gotify.net/docs/pushmsg"} target="_blank" rel="noopener noreferrer">{provider==="telegram"?"Telegram":"Gotify"} setup guide ↗</a></Text>
 {provider==="telegram"?<label>Chat ID<Input value={target} onChange={e=>setTarget(e.target.value)} placeholder="e.g. 123456789"/></label>:<label>Server URL<Input type="url" value={url} onChange={e=>setUrl(e.target.value)} placeholder="https://gotify.example.com"/></label>}
 <PasswordField label={config.configured?"Token · leave blank to keep":provider==="telegram"?"Bot token":"Application token"} value={token} set={setToken} required={false} autoComplete="new-password"/>
 <Flex gap="2" wrap="wrap"><Button type="submit" className="primary">Save integration</Button><Button type="button" variant="outline" disabled={!config.configured} onClick={()=>void act(true)}>Send test</Button></Flex>
 {message&&<Text role="status">{message}</Text>}</Stack></Box>;
}
export function NotificationControls({data,onSaved}:{data:{notifications?:Record<string,Config>;notification_types?:string[]};onSaved:()=>void}) {
 return <Stack className="notification-controls" gap="4"><Text className="info-note">Connect services and choose which sync events to send.</Text><Heading size="md">Integration configuration</Heading><Text className="info-note integration-help">Save each integration before sending a test message.</Text>
 {(["telegram","gotify"] as const).map(p=><Integration key={p} provider={p} config={data.notifications?.[p]||{}} onSaved={onSaved}/>)}
 <Heading size="md" className="notification-types-heading">Notification types</Heading><Text className="info-note events-help">Selected events are sent to every enabled integration.</Text>
 <Box className="notification-types-card" borderWidth="1px" rounded="lg" p="4"><NoticeTypes initial={data.notification_types||EMPTY_TYPES} onSaved={onSaved}/></Box><DeliveryHistory/></Stack>;
}
