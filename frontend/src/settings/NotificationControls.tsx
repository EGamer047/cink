import {notify} from "../notifications";
import {PasswordField,Switch} from "./SettingFields";
import {useState,useEffect} from "react";
import {Box,Button,Text,Stack,Flex,Input,Heading} from "@chakra-ui/react";
import {apiRequest} from "../api";
import {NoticeTypes} from "./NoticeTypes";
const EMPTY_TYPES:string[]=[];
type Config={enabled?:boolean;configured?:boolean;target?:string;url?:string};
function Integration({provider,config,onSaved}:{provider:"telegram"|"gotify";config:Config;onSaved:()=>void}) {
 const [enabled,setEnabled]=useState(!!config.enabled),[target,setTarget]=useState(config.target||""),[url,setUrl]=useState(config.url||""),[token,setToken]=useState(""),[message,setMessage]=useState("");
 useEffect(()=>{setEnabled(!!config.enabled);setTarget(config.target||"");setUrl(config.url||"");setToken("")},[config]);
 async function act(test:boolean) {
  try{await apiRequest("settings/notifications/"+provider+(test?"/test":""),test?"POST":"PUT",test?{}:{enabled,target,url,token});setMessage("");notify(test?"Test notification sent.":"Integration saved.");if(!test)onSaved()}catch(e){setMessage((e as Error).message)}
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
 return <Stack className="notification-controls" gap="4"><Text>Connect services and choose which sync events to send.</Text><Heading size="md">Integration configuration</Heading><Text>Save each integration before sending a test message.</Text>
 {(["telegram","gotify"] as const).map(p=><Integration key={p} provider={p} config={data.notifications?.[p]||{}} onSaved={onSaved}/>)}
 <Heading size="md">Notification types</Heading><Text>Selected events are sent to every enabled integration.</Text>
 <Box borderWidth="1px" rounded="lg" p="4"><NoticeTypes initial={data.notification_types||EMPTY_TYPES} onSaved={onSaved}/></Box></Stack>;
}
