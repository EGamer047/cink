import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { Box, Button, Flex, Heading, Input, Stack, Text } from "@chakra-ui/react";
import { apiRequest, apiSlice } from "../api";
import { store } from "../store";

type Session = { authenticated:boolean; mfa_required:boolean; must_change?:boolean; username?:string };
export function AuthGate({children}:{children:ReactNode}) {
  const [session,setSession]=useState<Session|null>(null);
  const [error,setError]=useState("");
  const [busy,setBusy]=useState(false);
  const lastActivity=useRef(Date.now());
  const lastSent=useRef(0);
  const idleMinutes=useRef(5);
  const lock=useCallback((message="")=>{
    setSession({authenticated:false,mfa_required:false});
    setError(message);
    store.dispatch(apiSlice.util.resetApiState());
  },[]);
  const logout=useCallback(async(message="")=>{
    try { await apiRequest("auth/logout","POST"); } finally { lock(message); }
  },[lock]);
  useEffect(()=>{
    apiRequest<Session>("auth/session").then(setSession).catch(()=>{lock("Could not reach Cink.");});
  },[lock]);
  useEffect(()=>{
    const expired=()=>lock("Your session has expired. Sign in again.");
    const signout=()=>{void logout().catch(()=>{});};
    window.addEventListener("cink-session-expired",expired);
    window.addEventListener("cink-signout",signout);
    return ()=>{window.removeEventListener("cink-session-expired",expired);window.removeEventListener("cink-signout",signout);};
  },[lock,logout]);
  useEffect(()=>{
    if(!session?.authenticated || session.must_change)return;
    lastActivity.current=Date.now();
    apiRequest<{idle_minutes?:number}>("settings").then(s=>{idleMinutes.current=s.idle_minutes??5;}).catch(()=>{});
    const activity=()=>{
      const now=Date.now();
      lastActivity.current=now;
      if(now-lastSent.current>=15000){
        lastSent.current=now;
        void apiRequest("auth/activity","POST").catch(()=>{});
      }
    };
    const events=["pointerdown","pointermove","keydown","wheel","touchstart"];
    events.forEach(e=>document.addEventListener(e,activity,{passive:true}));
    const timer=setInterval(()=>{
      if(idleMinutes.current && Date.now()-lastActivity.current>=idleMinutes.current*60000)
        void logout("You were signed out after inactivity.").catch(()=>{});
    },5000);
    return ()=>{events.forEach(e=>document.removeEventListener(e,activity));clearInterval(timer);};
  },[session,logout]);
  async function submit(e:FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const data=new FormData(e.currentTarget);
    const mode=session?.must_change?"password":session?.mfa_required?"mfa":"login";
    if(mode==="password" && data.get("password")!==data.get("confirm")) {setError("Passwords do not match.");return;}
    const body:Record<string,unknown>=Object.fromEntries(data);
    delete body.confirm;
    if(mode==="mfa") body.remember_device=data.get("remember_device")==="on";
    setBusy(true);setError("");
    try {setSession(await apiRequest<Session>("auth/"+mode,"POST",body));}
    catch(err){setError((err as Error).message);}
    finally{setBusy(false);}
  }
  if(!session)return <Box p="6">Loading Cink…</Box>;
  if(session.authenticated&&!session.must_change)return <>{children}</>;
  const change=!!session.must_change, mfa=!!session.mfa_required;
  return <Flex minH="100vh" align="center" justify="center" p="4">
    <Box width="full" maxW="420px" borderWidth="1px" borderColor="border" bg="bg.panel" borderRadius="xl" p="6">
      <Stack gap="4">
        <Flex align="center" gap="3"><img src="/static/cink.svg" width="42" alt=""/><Heading size="lg">Cink</Heading></Flex>
        <Heading size="xl">{change?"Change your password":mfa?"Verify your sign in":"Sign in"}</Heading>
        <Text color="fg.muted">{change?"Choose a new password to continue.":mfa?"Enter an authenticator or recovery code.":"Sign in to manage your Cink workspace."}</Text>
        <form onSubmit={submit}><Stack gap="3">
          {!mfa&&<label>Username<Input name="username" defaultValue={session.username||""} autoComplete="username" required autoFocus/></label>}
          {change&&<label>Current password<Input name="current_password" type="password" autoComplete="current-password" required/></label>}
          {!mfa&&<label>{change?"New password":"Password"}<Input name="password" type="password" minLength={change?12:undefined} autoComplete={change?"new-password":"current-password"} required/></label>}
          {change&&<label>Confirm new password<Input name="confirm" type="password" minLength={12} autoComplete="new-password" required/></label>}
          {mfa&&<><label>Verification code<Input name="code" autoComplete="one-time-code" required autoFocus/></label><label><input type="checkbox" name="remember_device"/> Remember this device for 14 days</label></>}
          {error&&<Text role="alert" color="fg.error">{error}</Text>}
          <Button type="submit" loading={busy}>{change?"Save password":mfa?"Verify":"Sign in"}</Button>
          {(change||mfa)&&<Button type="button" variant="outline" onClick={()=>void logout().catch(()=>{})}>Sign out</Button>}
        </Stack></form>
      </Stack>
    </Box>
  </Flex>;
}



