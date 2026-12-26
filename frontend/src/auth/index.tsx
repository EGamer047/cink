import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { Box, Button, Flex, Heading, Input, Stack, Text } from "@chakra-ui/react";
import { apiRequest, apiSlice } from "../api";
import { store } from "../store";
import {PasswordStrength} from "../PasswordStrengthMeter";
import {canOpenPage} from "../access";
import {SessionContext, type WorkspaceSession} from "../sessionContext";
import {useUserTheme} from "../userTheme";
import {MfaSetupGuide,RecoveryCodeList} from "./MfaSetup";
import {prefetchProgress} from "../onboarding/progress";
import {announceNoticeSession, noticeSessionEvent, setNoticeUser} from "../noticeStorage";

type Session = WorkspaceSession;
function PasswordField({label,name,autoComplete,initial="",onChange,minLength}:{label:string;name:string;autoComplete:string;initial?:string;onChange?:(v:string)=>void;minLength?:number}) {
 const [visible,setVisible]=useState(false);
 return <label>{label}<span className="password-wrap"><Input name={name} type={visible?"text":"password"} autoComplete={autoComplete} defaultValue={initial} minLength={minLength} required onChange={e=>onChange?.(e.target.value)}/>
 <button type="button" className="password-preview" aria-label={(visible?"Hide":"Show")+" "+label.toLowerCase()} aria-pressed={visible} onClick={()=>setVisible(!visible)}>
 <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/>{visible&&<path d="m3 3 18 18"/>}</svg></button></span></label>;
}
export function AuthGate({children}:{children:ReactNode}) {
 const [session,setSession]=useState<Session|null>(null);
 setNoticeUser(session?.authenticated&&!session.must_change&&(!session.force_mfa||session.mfa_enabled)
  ? session.user_id??null : null);
 useEffect(()=>{
  prefetchProgress(session?.authenticated&&!session.must_change&&(!session.force_mfa||session.mfa_enabled)?session.username:undefined);
 },[session]);
 const themeReady=useUserTheme(session?.authenticated&&!session.must_change?session.username:undefined);
 const [restored,setRestored]=useState(()=>{try{return sessionStorage.getItem("cink-restore-signin")==="yes"}catch{return false}});
 useEffect(()=>{
  if(session?.authenticated&&!session.must_change&&restored){
   try{sessionStorage.removeItem("cink-restore-signin")}catch{/* storage unavailable */}
   setRestored(false);
  }
 },[session,restored]);
 const [error,setError]=useState(""),[busy,setBusy]=useState(false),[newPassword,setNewPassword]=useState("");
 const [,refreshRoute]=useState(0);
 useEffect(()=>{
  const changed=()=>refreshRoute(n=>n+1);
  window.addEventListener("hashchange",changed);window.addEventListener("popstate",changed);
  return()=>{window.removeEventListener("hashchange",changed);window.removeEventListener("popstate",changed)};
 },[]);
 const loginPassword=useRef("");
 const lastActivity=useRef(Date.now()),lastSent=useRef(0),idleMinutes=useRef(5);
 const lock=useCallback((message="")=>{
  loginPassword.current="";setNewPassword("");
  setSession({authenticated:false,mfa_required:false});setError(message);
  store.dispatch(apiSlice.util.resetApiState());
 },[]);
 const logout=useCallback(async(message="")=>{
  try {await apiRequest("auth/logout","POST");announceNoticeSession();lock(message);} catch {lock("Sign-out could not reach the server. Your session may still be active. Reconnect and sign out again.");}
 },[lock]);
 useEffect(()=>{apiRequest<Session>("auth/session").then(setSession).catch(()=>lock("Could not reach Cink Stor."));},[lock]);
 useEffect(()=>{
  const expired=()=>lock("Your session has expired. Sign in again.");
  const signout=()=>{void logout().catch(()=>{});};
  const storage=(e:StorageEvent)=>{if(e.key===noticeSessionEvent)lock("The account changed in another tab. Sign in again.");};
  window.addEventListener("storage",storage);
  window.addEventListener("cink-session-expired",expired);window.addEventListener("cink-signout",signout);
  return ()=>{window.removeEventListener("storage",storage);window.removeEventListener("cink-session-expired",expired);window.removeEventListener("cink-signout",signout);};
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
   if(mode==="login")loginPassword.current=next.must_change||next.mfa_required||next.force_mfa?String(data.get("password")||""):"";
   if(mode==="password")loginPassword.current=next.force_mfa?String(data.get("password")||""):""; else if(!next.must_change&&!next.mfa_required&&!next.force_mfa)loginPassword.current="";
   const resolved=next.authenticated?await apiRequest<Session>("auth/session"):next;
   if(resolved.authenticated)announceNoticeSession();
   setNewPassword("");setSession(resolved);
  }catch(err){setError((err as Error).message);}finally{setBusy(false);}
 }
 if(!session)return <Box p="6">Loading Cink Stor…</Box>;
 if(session.authenticated&&!session.must_change&&session.force_mfa&&!session.mfa_enabled)return <RequiredMfa password={loginPassword.current} onDone={next=>{loginPassword.current="";setSession(next)}} onLogout={()=>void logout()}/>;
 if(session.authenticated&&!session.must_change){
  if(!themeReady)return <Box p="6">Loading workspace…</Box>;
  if(!session.role||!["admin","network","general"].includes(session.role)){
   return <Box p="6"><Text role="alert">Your account permissions could not be loaded.</Text><Button onClick={()=>void logout()}>Sign out</Button></Box>;
  }
  if(!canOpenPage(session.role,location.pathname.split("/")[2]||"dashboard",location.hash)){
   location.replace("/ui/dashboard");return null;
  }
  return <SessionContext.Provider value={session}>{children}</SessionContext.Provider>;
 }
 const change=!!session.must_change,mfa=!!session.mfa_required,mode=change?"change":mfa?"mfa":"login";
 return <Flex minH="100vh" align="center" justify="center" p="4">
  <Box className="auth-card" width="full" maxW="460px" borderWidth="1px" borderColor="border" bg="bg.panel" borderRadius="xl" p="6">
   <Stack gap="4">
    <Flex align="center" gap="3"><img src="/static/cink.svg" width="42" alt=""/><Heading size="lg">Cink Stor</Heading></Flex>
    <Heading size="xl">{change?"Change your password":mfa?"Verify your sign in":"Sign in"}</Heading>
    <Text color="fg.muted">{change?"Choose a new password to continue.":mfa?"Enter an authenticator or recovery code.":"Sign in to manage your Cink Stor workspace."}</Text>
    {restored&&!change&&!mfa&&<div className="restore-account-warning" role="status"><b>Backup restored</b><p>Sign in with the username and password from the backup. Use its MFA method if prompted. The account created during fresh setup has been replaced.</p></div>}
    <form key={mode} onSubmit={submit}><Stack gap="3">
     {!mfa&&<label>Username<Input name="username" defaultValue={session.username||""} autoComplete="username" required autoFocus/> </label>}
     {change&&<PasswordField label="Current password" name="current_password" autoComplete="current-password" initial={loginPassword.current}/>}
     {!mfa&&<PasswordField label={change?"New password":"Password"} name="password" autoComplete={change?"new-password":"current-password"} minLength={change?12:undefined} onChange={change?setNewPassword:undefined}/>}
     {change&&<><PasswordField label="Confirm new password" name="confirm" autoComplete="new-password" minLength={12}/>
      <PasswordStrength value={newPassword}/></>}
     {mfa&&<><label>Verification code<Input name="code" autoComplete="one-time-code" required autoFocus/></label><label><input type="checkbox" name="remember_device"/> Remember this device for 14 days</label></>}
     {error&&<Text role="alert" color="fg.error">{error}</Text>}
     <Button type="submit" loading={busy}>{change?"Save password":mfa?"Verify":"Sign in"}</Button>
     {(change||mfa)&&<Button type="button" variant="outline" onClick={()=>void logout().catch(()=>{})}>Sign out</Button>}
    </Stack></form>
   </Stack>
  </Box>
 </Flex>;
}

function RequiredMfa({password,onDone,onLogout}:{password:string;onDone:(s:Session)=>void;onLogout:()=>void}){
 const [current,setCurrent]=useState(password);
 const [setup,setSetup]=useState<{qr:string;secret:string}|null>(null),[codes,setCodes]=useState<string[]|null>(null),[error,setError]=useState(""),[saved,setSaved]=useState(false);
 async function start(){try{setError("");setSetup(await apiRequest("auth/mfa/setup","POST",{password:current}));}catch(e){setError((e as Error).message)}}
 async function confirm(e:FormEvent<HTMLFormElement>){e.preventDefault();try{const code=new FormData(e.currentTarget).get("code");const result=await apiRequest<{recovery_codes:string[]}>("auth/mfa/confirm","POST",{code});setCodes(result.recovery_codes)}catch(e){setError((e as Error).message)}}
 return <Flex minH="100vh" align="center" justify="center" p="4"><Box className="auth-card" width="full" maxW="540px" p="6"><Stack gap="4">
 <Flex align="center" gap="3"><img src="/static/cink.svg" width="42" alt=""/><Heading size="lg">Cink Stor</Heading></Flex>
 <Heading size="xl">{codes?"Save your recovery codes":"Set up MFA"}</Heading><Text color="fg.muted">{codes?"Keep these codes somewhere safe before continuing.":"Your administrator requires authenticator setup before you can continue."}</Text>
 {!setup&&<>{!password&&<label>Current password<Input type="password" value={current} onChange={e=>setCurrent(e.target.value)} autoComplete="current-password"/></label>}<Button onClick={()=>void start()}>Set up authenticator</Button></>}
 {setup&&!codes&&<><MfaSetupGuide qr={setup.qr} secret={setup.secret}/><form onSubmit={confirm}><Stack gap="3"><label>Six-digit code<Input name="code" required pattern="[0-9]{6}" inputMode="numeric" autoComplete="one-time-code"/></label><Button type="submit">Verify</Button></Stack></form></>}
 {codes&&<><RecoveryCodeList codes={codes}/><label><input type="checkbox" checked={saved} onChange={e=>setSaved(e.target.checked)}/> I saved my recovery codes</label><Button disabled={!saved} onClick={()=>void apiRequest<Session>("auth/session").then(onDone).catch(e=>setError(e.message))}>Continue</Button></>}
 {error&&<p role="alert">{error}</p>}{!codes&&<Button variant="outline" onClick={onLogout}>Sign out</Button>}
 </Stack></Box></Flex>
}


