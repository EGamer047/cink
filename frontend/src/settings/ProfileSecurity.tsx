import {notify} from "../notifications";
import {PasswordField} from "./SettingFields";
import {useState,useEffect,useRef} from "react";
import {Box,Button,Stack,Text,Flex,Input} from "@chakra-ui/react";
import {apiRequest} from "../api";
import {PasswordStrength} from "../PasswordStrengthMeter";
import {MfaSetupGuide} from "../auth/MfaSetup";
type Session={username?:string;mfa_enabled?:boolean};
function Password({label,value,set,autoComplete="current-password"}:{label:string;value:string;set:(v:string)=>void;autoComplete?:string}) {
 return <PasswordField label={label} value={value} set={set} autoComplete={autoComplete}/>;
}
export function ProfileSecurity({session,onSaved}:{session:Session;onSaved:()=>void}) {
 const [name,setName]=useState(session.username||""),[newName,setNewName]=useState(session.username||""),[password,setPassword]=useState(""),[mode,setMode]=useState(""),[current,setCurrent]=useState(""),[next,setNext]=useState(""),[confirm,setConfirm]=useState(""),[code,setCode]=useState(""),[message,setMessage]=useState(""),[setup,setSetup]=useState<{qr?:string;secret?:string;recovery_codes?:string[]}>({});
 const [codesSaved,setCodesSaved]=useState(false);
 const dialog=useRef<HTMLDialogElement>(null);
 useEffect(()=>{setName(session.username||"")},[session.username]);
 useEffect(()=>{if(mode)dialog.current?.showModal()},[mode]);
 function close(){setCodesSaved(false);setMode("");setCurrent("");setNext("");setConfirm("");setCode("");setSetup({});setMessage("")}
 async function submit(){
  try{
   if(mode==="password"){
    if(next!==confirm)throw Error("Passwords do not match.");
    if(next.length<12)throw Error("Use at least 12 characters.");
    await apiRequest("auth/password","POST",{username:newName,current_password:current,password:next});
   }else if(mode==="disable")await apiRequest("auth/mfa/disable","POST",{password:current,code});
   else if(mode==="devices")await apiRequest("auth/devices/revoke","POST",{});
   else if(mode==="setup"){
    if(!setup.qr){setSetup(await apiRequest("auth/mfa/setup","POST",{password:current}));setCurrent("");return}
    const result=await apiRequest<{recovery_codes:string[]}>("auth/mfa/confirm","POST",{code});setSetup({recovery_codes:result.recovery_codes});onSaved();return;
   }
   close();window.dispatchEvent(new Event("cink-profile-change"));onSaved();notify("Account settings saved.");
  }catch(e){setMessage((e as Error).message)}
 }
 return <Stack gap="4" className="profile-security">
 <form onSubmit={async e=>{e.preventDefault();try{await apiRequest("auth/username","POST",{username:name,password});setPassword("");setMessage("");notify("Username saved.");window.dispatchEvent(new Event("cink-profile-change"));onSaved()}catch(err){setMessage((err as Error).message)}}}>
 <Stack gap="3"><label>Username<Input value={name} onChange={e=>setName(e.target.value)} required minLength={3} maxLength={64}/></label>
 <Password label="Confirm password" value={password} set={setPassword}/><Button className="primary" type="submit" alignSelf="start">Save username</Button></Stack></form>
 <Box className="box account-security"><Stack gap="3"><h3>Account security</h3>
 <Flex gap="2" wrap="wrap"><Button variant="outline" onClick={()=>{setNewName(session.username||"");setMode("password")}}><ActionIcon path="M12 3l8 3v6c0 5-4 8-8 10-4-2-8-5-8-10V6zM9 12l2 2 4-5"/>Change password</Button><Button variant="outline" onClick={()=>window.dispatchEvent(new Event("cink-signout"))}><ActionIcon path="M10 4H4v16h6m5-12 4 4-4 4m-7-4h11"/>Sign out</Button></Flex>
 <hr/><Text fontWeight="bold">Authenticator MFA · {session.mfa_enabled?"Enabled":"Disabled"}</Text>
 <Flex gap="2"><Button variant="outline" onClick={()=>setMode(session.mfa_enabled?"disable":"setup")}><ActionIcon path="M12 3l8 3v6c0 5-4 8-8 10-4-2-8-5-8-10V6zM9 12l2 2 4-5"/>{session.mfa_enabled?"Disable MFA":"Set up MFA"}</Button>
 {session.mfa_enabled&&<Button variant="outline" onClick={()=>setMode("devices")}><ActionIcon path="M4 10a8 8 0 1 1 2 8M4 4v6h6"/>Forget trusted devices</Button>}</Flex><Text className="info-note">Use a time-based authenticator and one-time recovery codes.</Text></Stack></Box>
 {message&&!mode&&<Text role="status">{message}</Text>}
 {mode&&<dialog aria-label={setup.recovery_codes?"Save your recovery codes":{password:"Change account credentials",disable:"Disable authenticator",devices:"Forget trusted devices?",setup:"Set up authenticator"}[mode]} ref={dialog} onCancel={e=>{e.preventDefault();if(!setup.recovery_codes)close()}} style={{margin:"auto",width:"min(740px, 95vw)",padding:24,borderRadius:12,background:"var(--cink-card)",color:"var(--cink-ink)"}}>
 <form onSubmit={e=>{e.preventDefault();void submit()}}><Stack gap="3">
 <Box display="flex" justifyContent="space-between" alignItems="center"><Text fontWeight="bold" fontSize="xl">{setup.recovery_codes?"Save your recovery codes":{password:"Change account credentials",disable:"Disable authenticator",devices:"Forget trusted devices?",setup:"Set up authenticator"}[mode]}</Text>{!setup.recovery_codes&&<Button type="button" variant="outline" aria-label="Close dialog" onClick={close}><ActionIcon path="M6 6l12 12M18 6 6 18"/></Button>}</Box>
 {mode==="devices"&&<Text>All trusted devices will need to verify their sign in again.</Text>}
 {mode==="password"&&<label>Username<Input value={newName} onChange={e=>setNewName(e.target.value)} minLength={3} maxLength={64} required/></label>}
 {(mode==="password"||mode==="disable"||mode==="setup"&&!setup.qr&&!setup.recovery_codes)&&<Password label={mode==="setup"?"Confirm password":mode==="disable"?"Password":"Current password"} value={current} set={setCurrent}/>}
 {mode==="password"&&<><Password label="New password" autoComplete="new-password" value={next} set={setNext}/><Password label="Confirm new password" autoComplete="new-password" value={confirm} set={setConfirm}/><PasswordStrength value={next} confirm={confirm}/></>}

 {setup.qr&&<MfaSetupGuide qr={setup.qr} secret={setup.secret||""}/>}
 {(mode==="disable"||mode==="setup"&&setup.qr)&&<label>{mode==="setup"?"Six-digit code":"Authenticator or recovery code"}<Input value={code} onChange={e=>setCode(e.target.value)} required pattern={mode==="setup"?"[0-9]{6}":undefined} inputMode={mode==="setup"?"numeric":"text"} autoComplete="one-time-code"/></label>}
 {setup.recovery_codes&&<Stack gap="3"><Text>Store these codes securely. Each works once.</Text><pre>{setup.recovery_codes.join("\n")}</pre>
 <Button type="button" variant="outline" onClick={async()=>{try{await navigator.clipboard.writeText(setup.recovery_codes!.join("\n"));notify("Recovery codes copied.")}catch{setMessage("Copy is unavailable here. Select the codes or print them.")}}}>Copy codes</Button>
 <Button type="button" variant="outline" onClick={()=>{const frame=document.createElement("iframe");frame.style.cssText="position:fixed;width:0;height:0;border:0";document.body.append(frame);const doc=frame.contentDocument;if(doc){const pre=doc.createElement("pre");pre.textContent=setup.recovery_codes!.join("\n");doc.body.append(pre);frame.contentWindow?.print()}setTimeout(()=>frame.remove(),1000)}}>Print codes</Button>
 <label><input type="checkbox" checked={codesSaved} onChange={e=>setCodesSaved(e.target.checked)}/> I backed up my codes</label></Stack>}
 {message&&<Text role="alert">{message}</Text>}
 <Flex justify="flex-end" gap="2">{!setup.recovery_codes&&<Button type="button" variant="outline" onClick={close}>Cancel</Button>}{setup.recovery_codes&&<Button type="button" disabled={!codesSaved} onClick={close}>Close</Button>}{!setup.recovery_codes&&<Button className="primary" type="submit">{mode==="devices"?"Confirm":"Save"}</Button>}</Flex>
 </Stack></form></dialog>}
 </Stack>
}

function ActionIcon({path}:{path:string}){
 return <svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={path}/></svg>;
}

