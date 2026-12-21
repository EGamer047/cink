import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { Box, Button, Flex, Heading, Input, Stack, Text } from "@chakra-ui/react";
import { apiRequest, apiSlice } from "../api";
import { store } from "../store";

type Session = { authenticated:boolean; mfa_required:boolean; must_change?:boolean; username?:string };
function PasswordField({label,name,autoComplete,initial="",onChange,minLength}:{label:string;name:string;autoComplete:string;initial?:string;onChange?:(v:string)=>void;minLength?:number}) {
 const [visible,setVisible]=useState(false);
 return <label>{label}<span className="password-wrap"><Input name={name} type={visible?"text":"password"} autoComplete={autoComplete} defaultValue={initial} minLength={minLength} required onChange={e=>onChange?.(e.target.value)}/>
 <button type="button" className="password-preview" aria-label={(visible?"Hide":"Show")+" "+label.toLowerCase()} aria-pressed={visible} onClick={()=>setVisible(!visible)}>
 <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/>{visible&&<path d="m3 3 18 18"/>}</svg></button></span></label>;
}
function strength(value:string) {
 if(!value)return 0;
 return Number(value.length>=8)+Number(value.length>=12)+Number(/[a-z]/.test(value)&&/[A-Z]/.test(value))+Number(/\d/.test(value)&&/[^a-zA-Z0-9]/.test(value));
}
export function AuthGate({children}:{children:ReactNode}) {
 const [session,setSession]=useState<Session|null>(null);
 const [restored,setRestored]=useState(()=>{try{return sessionStorage.getItem("cink-restore-signin")==="yes"}catch{return false}});
 useEffect(()=>{
  if(session?.authenticated&&!session.must_change&&restored){
   try{sessionStorage.removeItem("cink-restore-signin")}catch{/* storage unavailable */}
   setRestored(false);
  }
 },[session,restored]);
 const [error,setError]=useState(""),[busy,setBusy]=useState(false),[newPassword,setNewPassword]=useState("");
 const loginPassword=useRef("");
 const lastActivity=useRef(Date.now()),lastSent=useRef(0),idleMinutes=useRef(5);
 const lock=useCallback((message="")=>{
  loginPassword.current="";setNewPassword("");
  setSession({authenticated:false,mfa_required:false});setError(message);
  store.dispatch(apiSlice.util.resetApiState());
 },[]);
 const logout=useCallback(async(message="")=>{
  try {await apiRequest("auth/logout","POST");lock(message);} catch {lock("Sign-out could not reach the server. Your session may still be active. Reconnect and sign out again.");}
 },[lock]);
 useEffect(()=>{apiRequest<Session>("auth/session").then(setSession).catch(()=>lock("Could not reach Cink."));},[lock]);
 useEffect(()=>{
  const expired=()=>lock("Your session has expired. Sign in again.");
  const signout=()=>{void logout().catch(()=>{});};
  window.addEventListener("cink-session-expired",expired);window.addEventListener("cink-signout",signout);
  return ()=>{window.removeEventListener("cink-session-expired",expired);window.removeEventListener("cink-signout",signout);};
 },[lock,logout]);
 useEffect(()=>{
  if(!session?.authenticated||session.must_change)return;
  let pending:ReturnType<typeof setTimeout>|undefined;
  const loadIdle=()=>{void apiRequest<{idle_minutes?:number}>("settings").then(s=>{idleMinutes.current=s.idle_minutes??5;}).catch(()=>{});};
  loadIdle();
  const send=()=>{pending=undefined;lastSent.current=Date.now();void apiRequest("auth/activity","POST").catch(()=>{});};
  const activity=()=>{
   const now=Date.now();if(now-lastActivity.current<1000)return;
   lastActivity.current=now;
   try{localStorage.setItem("cink-activity",String(now))}catch{/* Storage unavailable. */}
   if(now-lastSent.current>=15000){if(pending)clearTimeout(pending);send();}
   else if(!pending)pending=setTimeout(send,15000-(now-lastSent.current));
  };
  lastActivity.current=0;activity();
  const storage=(e:StorageEvent)=>{if(e.key==="cink-activity")lastActivity.current=Math.max(lastActivity.current,Number(e.newValue)||0);};
  const events=["pointerdown","pointermove","keydown","wheel","touchstart"];
  events.forEach(e=>document.addEventListener(e,activity,{passive:true,capture:true}));
  window.addEventListener("storage",storage);window.addEventListener("focus",loadIdle);window.addEventListener("cink-settings-change",loadIdle);
  const timer=setInterval(()=>{
   let shared=0;try{shared=Number(localStorage.getItem("cink-activity"))||0}catch{/* Storage unavailable. */}
   if(idleMinutes.current&&Date.now()-Math.max(lastActivity.current,shared)>=idleMinutes.current*60000)void logout("You were signed out after inactivity.").catch(()=>{});
  },5000);
  return ()=>{events.forEach(e=>document.removeEventListener(e,activity,true));clearInterval(timer);if(pending)clearTimeout(pending);window.removeEventListener("storage",storage);window.removeEventListener("focus",loadIdle);window.removeEventListener("cink-settings-change",loadIdle);};
 },[session,logout]);
 async function submit(e:FormEvent<HTMLFormElement>) {
  e.preventDefault();const data=new FormData(e.currentTarget);
  const mode=session?.must_change?"password":session?.mfa_required?"mfa":"login";
  if(mode==="password"&&data.get("password")!==data.get("confirm")){setError("Passwords do not match.");return;}
  const body:Record<string,unknown>=Object.fromEntries(data);delete body.confirm;
  if(mode==="mfa")body.remember_device=data.get("remember_device")==="on";
  setBusy(true);setError("");
  try {
   const next=await apiRequest<Session>("auth/"+mode,"POST",body);
   if(mode==="login")loginPassword.current=next.must_change||next.mfa_required?String(data.get("password")||""):"";
   if(mode==="password"||(!next.must_change&&!next.mfa_required))loginPassword.current="";
   setNewPassword("");setSession(next);
  }catch(err){setError((err as Error).message);}finally{setBusy(false);}
 }
 if(!session)return <Box p="6">Loading Cink…</Box>;
 if(session.authenticated&&!session.must_change)return <>{children}</>;
 const change=!!session.must_change,mfa=!!session.mfa_required,mode=change?"change":mfa?"mfa":"login";
 const score=strength(newPassword);
 return <Flex minH="100vh" align="center" justify="center" p="4">
  <Box className="auth-card" width="full" maxW="460px" borderWidth="1px" borderColor="border" bg="bg.panel" borderRadius="xl" p="6">
   <Stack gap="4">
    <Flex align="center" gap="3"><img src="/static/cink.svg" width="42" alt=""/><Heading size="lg">Cink</Heading></Flex>
    <Heading size="xl">{change?"Change your password":mfa?"Verify your sign in":"Sign in"}</Heading>
    <Text color="fg.muted">{change?"Choose a new password to continue.":mfa?"Enter an authenticator or recovery code.":"Sign in to manage your Cink workspace."}</Text>
    {restored&&!change&&!mfa&&<div className="restore-account-warning" role="status"><b>Backup restored</b><p>Sign in with the username and password from the backup. Use its MFA method if prompted. The account created during fresh setup has been replaced.</p></div>}
    <form key={mode} onSubmit={submit}><Stack gap="3">
     {!mfa&&<label>Username<Input name="username" defaultValue={session.username||""} autoComplete="username" required autoFocus/> </label>}
     {change&&<PasswordField label="Current password" name="current_password" autoComplete="current-password" initial={loginPassword.current}/>}
     {!mfa&&<PasswordField label={change?"New password":"Password"} name="password" autoComplete={change?"new-password":"current-password"} minLength={change?12:undefined} onChange={change?setNewPassword:undefined}/>}
     {change&&<><PasswordField label="Confirm new password" name="confirm" autoComplete="new-password" minLength={12}/>
      <div className="password-strength" role="status"><div className="strength-track"><span style={{width:(score*25)+"%",background:score>=3?"var(--mint)":score>=2?"var(--gold)":"var(--red)"}}/></div><small>Password strength · {!newPassword?"Enter a password":score>=3?"Good":score>=2?"Fair":"Weak"}</small></div></>}
     {mfa&&<><label>Verification code<Input name="code" autoComplete="one-time-code" required autoFocus/></label><label><input type="checkbox" name="remember_device"/> Remember this device for 14 days</label></>}
     {error&&<Text role="alert" color="fg.error">{error}</Text>}
     <Button type="submit" loading={busy}>{change?"Save password":mfa?"Verify":"Sign in"}</Button>
     {(change||mfa)&&<Button type="button" variant="outline" onClick={()=>void logout().catch(()=>{})}>Sign out</Button>}
    </Stack></form>
   </Stack>
  </Box>
 </Flex>;
}
