import {waitForOperation} from "../files/sourceRequest";
import {displayDate,displayTimestamp} from "../dateFormat";
import {useEffect,useState} from "react";
import {apiRequest} from "../api";
import {Box,Button,Heading,Stack,Text} from "@chakra-ui/react";
import {PasswordField,Switch} from "./SettingFields";
import {FeatureIcon} from "../FeatureIcon";
import {notify} from "../notifications";
import "./feature-settings.css";

type Token={id:string;name:string;scopes:string[];jobs:string[];expires:number;created?:number;created_by?:string|null;token?:string};
const scopes=["status:read","runs:read","jobs:trigger"];
export function AutomationTokens(){
 const [tokens,setTokens]=useState<Token[]>([]),[jobs,setJobs]=useState<Array<{id:string;name:string}>>([]);
 const [name,setName]=useState(""),[selected,setSelected]=useState<string[]>(["status:read"]),[allowed,setAllowed]=useState<string[]>([]);
 const [days,setDays]=useState(30),[password,setPassword]=useState(""),[code,setCode]=useState("");
 const [secret,setSecret]=useState(""),[message,setMessage]=useState(""),[busy,setBusy]=useState(false);
 const [mfa,setMfa]=useState<boolean|null>(null);
 function reload(){void apiRequest<Token[]>("settings/automation-tokens").then(setTokens).catch(e=>setMessage(e.message))}
 useEffect(()=>{reload();void apiRequest<typeof jobs>("jobs").then(setJobs).catch(e=>setMessage(e.message));
  void apiRequest<{mfa_enabled:boolean}>("auth/session").then(s=>setMfa(s.mfa_enabled)).catch(e=>setMessage(e.message))},[]);
 function toggle(value:string,items:string[],set:(v:string[])=>void){set(items.includes(value)?items.filter(x=>x!==value):[...items,value])}
 async function create(e:React.FormEvent){e.preventDefault();setBusy(true);setMessage("");try{
  const r=await waitForOperation(()=>apiRequest<Token>("settings/automation-tokens","POST",{name,scopes:selected,jobs:allowed,days,password,code}));
  setSecret(r.token||"");setName("");setPassword("");setCode("");setAllowed([]);reload();
 }catch(err){setMessage((err as Error).message)}finally{setBusy(false)}}
 async function revoke(id:string){setBusy(true);try{await waitForOperation(()=>apiRequest("settings/automation-tokens/"+id,"DELETE"));reload();notify("Token revoked.")}catch(e){notify((e as Error).message,"error")}finally{setBusy(false)}}
 return <Box borderWidth="1px" rounded="lg" p="4"><Stack gap="3"><Heading size="md">Automation tokens</Heading>
 <Text className="info-note automation-token-intro">Use scoped bearer tokens with the integration API. Tokens are shown once after creation.</Text>
 {secret&&<div className="feature-status token-secret"><span className="feature-symbol"><FeatureIcon name="token"/></span><div><p>Copy this token to your automation now.</p><code style={{overflowWrap:"anywhere"}}>{secret}</code></div><Button variant="outline" onClick={()=>setSecret("")}>Dismiss</Button></div>}
 <form className="automation-token-form" onSubmit={create}>
 <label>Name<input required maxLength={100} value={name} onChange={e=>setName(e.target.value)}/></label>
 <fieldset><legend>Scopes</legend>{scopes.map(s=><Switch key={s} checked={selected.includes(s)} onChange={()=>toggle(s,selected,setSelected)}>{s}</Switch>)}</fieldset>
 {selected.includes("jobs:trigger")&&<fieldset><legend>Jobs this token may trigger</legend>
  <p className="token-scope-help info-note">Select at least one job to enable token creation. This token can trigger only the jobs selected here.</p>
  {!jobs.length?<p role="status" className="token-scope-help">No sync jobs are available. Create a job first or remove the jobs:trigger scope.</p>:jobs.map(j=><Switch key={j.id} checked={allowed.includes(j.id)} onChange={()=>toggle(j.id,allowed,setAllowed)}>{j.name}</Switch>)}</fieldset>}
 <label>Expires in days<input type="number" required min={1} max={365} value={days} onChange={e=>setDays(Number(e.target.value))}/></label>
 <PasswordField label="Current password" value={password} set={setPassword}/>
 {mfa&&<label>Authenticator or recovery code<input required autoComplete="one-time-code" value={code} onChange={e=>setCode(e.target.value)}/></label>}
 <Button className="primary" type="submit" alignSelf="start" disabled={mfa===null||busy||!selected.length||selected.includes("jobs:trigger")&&!allowed.length}>Create token</Button></form>
 {message&&<p role="status">{message}</p>}
 {tokens.map(t=><div className="token-row" key={t.id}><div className="feature-status"><span className="feature-symbol" data-kind="token"><FeatureIcon name="token"/></span><div><b>{t.name}</b><Text color="fg.muted" fontSize="sm">{t.scopes.join(", ")} · Expires {displayDate(new Date(t.expires*1000))}</Text><Text color="fg.muted" fontSize="sm">Created by {t.created_by||"Unknown"}{t.created?" · "+displayTimestamp(new Date(t.created*1000)):""}</Text></div></div>
  <details><summary>Revoke token</summary><Text>Existing clients using this token will lose access.</Text><Button variant="outline" className="token-revoke" disabled={busy} onClick={()=>void revoke(t.id)}>Confirm revoke</Button></details></div>)}
 </Stack></Box>;
}
