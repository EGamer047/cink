import {displayTimestamp} from "../dateFormat";
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { useWorkspaceSession } from "../sessionContext";
import { canDeleteUser, watchUserRefresh } from "./userRefresh";
import { apiRequest } from "../api";
import { Modal } from "../Modal";
import { PasswordStrength } from "../PasswordStrengthMeter";
import { ProfileAvatar } from "../settings/AvatarControls";

type Role = "general" | "network" | "admin";
type User = {id:number;username:string;role:Role;enabled:boolean;mfa_enabled:boolean;force_mfa:boolean;must_change:boolean;last_login:number|null;failed_attempts:number;avatar?:{png?:string;seed?:string}|null};
const labels:Record<Role,string> = {general:"General user",network:"Network user",admin:"Admin user"};
const descriptions:Record<Role,string> = {
 general:"Can run syncs and manage files. Settings access is limited to their own profile.",
 network:"Includes general access and can add directories and sync sources.",
 admin:"Full access to all areas, settings and user management."
};
const permissions:Record<Role,string[]> = {
 general:["Dashboard","Sync operations","File manager","Own profile"],
 network:["Dashboard","Sync operations","File manager","Own profile","Add directories","Add sync sources"],
 admin:["All application areas","Settings","User management"]
};
const paths:Record<string,React.ReactNode> = {
 user:<><circle cx="9" cy="7" r="4"/><path d="M2 21v-2a7 7 0 0 1 14 0v2m2-15a4 4 0 0 1 0 8m1 2a6 6 0 0 1 3 5"/></>,
 shield:<><path d="M12 22s8-4 8-11V5l-8-3-8 3v6c0 7 8 11 8 11Z"/><path d="m8 12 3 3 5-6"/></>,
 clock:<><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></>,
 alert:<><path d="m12 3 10 18H2Z"/><path d="M12 9v5m0 3h.01"/></>,
 lock:<><rect x="5" y="10" width="14" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/></>,
 edit:<><path d="m4 20 4-1 12-12-3-3L5 16Z"/><path d="m14 7 3 3"/></>,
 key:<><circle cx="8" cy="8" r="5"/><path d="m12 12 9 9m-5-5 3-3m-1 5 3-3"/></>,
 trash:<><path d="M3 6h18M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7m4-7v7"/></>,
 plus:<path d="M12 5v14M5 12h14"/>
};
function Icon({name}:{name:string}) {return <svg className="users-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{paths[name]}</svg>}
function Badge({children,tone="muted"}:{children:React.ReactNode;tone?:string}){return <span className={"users-badge "+(["general","network","admin"].includes(tone)?"role-":"")+tone}>{children}</span>}
function stamp(value:number|null){return value?displayTimestamp(new Date(value*1000)):"Never"}
function Secret({label,value,onChange,minLength=12}:{label:string;value:string;onChange:(s:string)=>void;minLength?:number}){
 const [visible,setVisible]=useState(false);
 return <label>{label}<span className="password-wrap"><input type={visible?"text":"password"} autoComplete="new-password" value={value} required minLength={minLength} onChange={e=>onChange(e.target.value)}/><button type="button" className="password-preview" aria-label={(visible?"Hide ":"Show ")+label} onClick={()=>setVisible(!visible)}><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/>{visible&&<path d="m3 3 18 18"/>}</svg></button></span></label>;
}
type Action={kind:"create"|"edit"|"password"|"mfa"|"delete";user?:User};
export function UsersPage(){
 const session=useWorkspaceSession();
 const requestVersion=useRef(0);
 const [refreshing,setRefreshing]=useState(false);
 const [users,setUsers]=useState<User[]>([]),[loading,setLoading]=useState(true),[error,setError]=useState(""),[notice,setNotice]=useState("");
 const [action,setAction]=useState<Action|null>(null),[username,setUsername]=useState(""),[role,setRole]=useState<Role>("general"),[enabled,setEnabled]=useState(true),[force,setForce]=useState(false),[password,setPassword]=useState(""),[confirm,setConfirm]=useState(""),[busy,setBusy]=useState(false),[formError,setFormError]=useState("");
 const [usernameError,setUsernameError]=useState("");
 const [resetUser,setResetUser]=useState<User|null>(null);
 async function resetOnboarding(){
  if(!resetUser)return;
  setBusy(true);
  try{
   await apiRequest("users/"+resetUser.id+"/onboarding/reset","POST");
   setNotice("Onboarding reset for "+resetUser.username+".");setResetUser(null);
   window.dispatchEvent(new Event("cink-onboarding-reset"));
  }catch(e){setNotice("");setError(e instanceof Error?e.message:String(e));setResetUser(null)}
  finally{setBusy(false)}
 }
 const load=useCallback(async()=>{
  const version=++requestVersion.current;setRefreshing(true);
  try{const d=await apiRequest<{users:User[]}>("users");if(version===requestVersion.current){setUsers(d.users);setError("")}}
  catch(e){if(version===requestVersion.current)setError(e instanceof Error?e.message:String(e))}
  finally{if(version===requestVersion.current){setLoading(false);setRefreshing(false)}}
 },[]);
 useEffect(()=>{
  void load();
  const stop=watchUserRefresh(window,document,()=>void load());
  return ()=>{stop();requestVersion.current++};
 },[load]);
 function open(a:Action){setAction(a);setUsername(a.user?.username||"");setRole(a.user?.role||"general");setEnabled(a.user?.enabled??true);setForce(a.user?.force_mfa||false);setPassword("");setConfirm("");setFormError("");setUsernameError("")}
 async function submit(e:FormEvent){
  e.preventDefault();if(!action)return;
  if(action.kind==="create"&&!/^[A-Za-z0-9_.-]{3,64}$/.test(username)){setUsernameError("Use 3–64 letters, numbers, dots, underscores or hyphens for the username.");return}
  if(["create","password"].includes(action.kind)&&password!==confirm){setFormError("Passwords do not match.");return}
  setBusy(true);setFormError("");
  try{
   const id=action.user?.id;
   if(action.kind==="create")await apiRequest("users","POST",{username,password,role,force_mfa:force});
   if(action.kind==="edit")await apiRequest("users/"+id,"PATCH",{role,enabled,force_mfa:action.user?.mfa_enabled?false:force});
   if(action.kind==="password")await apiRequest("users/"+id+"/password","POST",{password});
   if(action.kind==="mfa")await apiRequest("users/"+id+"/mfa/reset","POST",{});
   if(action.kind==="delete")await apiRequest("users/"+id,"DELETE");
   setAction(null);setNotice("User management changes saved.");await load();
  }catch(e){const message=(e as Error).message;if(action.kind==="create"&&message.toLowerCase().includes("username"))setUsernameError(message);else setFormError(message)}finally{setBusy(false)}
 }
 const confirmOnly=action?.kind==="mfa"||action?.kind==="delete";
 return <section data-tour="users-list" data-tour-ready={!loading} className="users-page"><header><div><p className="info-note">Manage accounts, access and sign-in security.</p></div><div className="users-actions"><button className="users-button" disabled={refreshing} onClick={()=>void load()}>{refreshing?"Refreshing…":"Refresh"}</button><button data-shortcut="add-user" className="primary users-button" onClick={()=>open({kind:"create"})}><Icon name="plus"/>Add user</button></div></header>
 {error&&<p role="alert">{error}</p>}{notice&&<p role="status">{notice}</p>}
 {loading?<p role="status">Loading users…</p>:!users.length?<p>No users found.</p>:<div className="users-list">{users.map(u=><article key={u.id}><header><span className="users-avatar"><ProfileAvatar avatar={u.avatar||null} username={u.username}/></span><div><h3>{u.username}</h3><div className="users-badges"><Badge tone={u.role}><Icon name="shield"/>{labels[u.role]}</Badge><Badge tone={u.enabled?"good":"muted"}>{u.enabled?"Enabled":"Disabled"}</Badge></div></div></header>
 <dl><div><dt><Icon name="clock"/>Last login</dt><dd>{stamp(u.last_login)}</dd></div><div><dt><Icon name="alert"/>Failed password attempts</dt><dd>{u.failed_attempts}</dd></div><div><dt><Icon name="shield"/>MFA</dt><dd><Badge tone={u.mfa_enabled?"good":u.force_mfa?"warn":"muted"}>{u.mfa_enabled?"Configured":u.force_mfa?"Required":"Not configured"}</Badge></dd></div><div><dt><Icon name="lock"/>Password change</dt><dd><Badge tone={u.must_change?"warn":"muted"}>{u.must_change?"Required":"Not required"}</Badge></dd></div></dl>
 <div className="users-actions">{([["edit","Edit access","edit"],["password","Reset password","key"],["mfa","Reset MFA","shield"],["delete","Delete","trash"]] as const).filter(([kind])=>(kind!=="mfa"||u.mfa_enabled)&&(kind!=="delete"||canDeleteUser(u,session?.username))).map(([kind,label,icon])=><button key={kind} className={"users-button "+(kind==="delete"?"danger":"")} onClick={()=>open({kind,user:u})}><Icon name={icon}/>{label}</button>)}<button className="users-button" onClick={()=>{setError("");setNotice("");setResetUser(u)}}><Icon name="clock"/>Reset onboarding</button></div></article>)}</div>}
 {resetUser&&<Modal title="Reset onboarding" onClose={()=>{if(!busy)setResetUser(null)}}><div className="users-form users-confirm"><p>Reset guided tour progress for {resetUser.username}? Their tours will be available again from the beginning.</p><footer><button disabled={busy} onClick={()=>setResetUser(null)}>Cancel</button><button className="primary" disabled={busy} onClick={()=>void resetOnboarding()}>Reset onboarding</button></footer></div></Modal>}
 {action&&<Modal title={({create:"Add user",edit:"Edit user access",password:"Reset user password",mfa:"Reset user MFA",delete:"Delete user"})[action.kind]} onClose={()=>{if(!busy)setAction(null)}}>
 <form className={"users-form "+(confirmOnly?"users-confirm":"")} onSubmit={submit}>
 {action.kind==="create"&&<label>Username<input value={username} onChange={e=>{setUsername(e.target.value);setUsernameError("")}} autoComplete="off" required aria-invalid={!!usernameError||undefined}/>{usernameError&&<small className="field-error" role="alert">{usernameError}</small>}</label>}
 {["create","edit"].includes(action.kind)&&<><label>Role<select value={role} onChange={e=>setRole(e.target.value as Role)}>{Object.entries(labels).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></label>
 <div className="users-role-info"><strong><Icon name="shield"/>Role permissions</strong><p>{descriptions[role]}</p><div className="users-badges">{permissions[role].map(p=><Badge key={p} tone={role}>{p}</Badge>)}</div></div>
 {action.kind==="edit"&&<label className="users-check"><input type="checkbox" checked={enabled} onChange={e=>setEnabled(e.target.checked)}/>Account enabled</label>}
 {!action.user?.mfa_enabled&&<label className="users-check"><input type="checkbox" checked={force} onChange={e=>setForce(e.target.checked)}/>Require MFA setup at next sign-in</label>}</>}
 {action.kind==="password"&&<p className="info-note">Use a temporary password of at least 6 characters. The user must set a new password at their next sign-in.</p>}
 {["create","password"].includes(action.kind)&&<><Secret label="New password" value={password} onChange={setPassword} minLength={action.kind==="password"?6:12}/><Secret label="Confirm new password" value={confirm} onChange={setConfirm} minLength={action.kind==="password"?6:12}/><PasswordStrength value={password} confirm={confirm}/></>}
 {action.kind==="mfa"&&<p>Reset MFA for {action.user?.username}? Their authenticator and recovery codes will be removed.</p>}
 {action.kind==="delete"&&<p>Delete {action.user?.username}? This cannot be undone.</p>}
 {formError&&<p role="alert" className="users-error">{formError}</p>}
 <footer><button type="button" disabled={busy} onClick={()=>setAction(null)}>Cancel</button><button className={"primary "+(action.kind==="delete"?"danger":"")} disabled={busy} type="submit">{action.kind==="create"?"Add user":action.kind==="delete"?"Delete user":action.kind==="mfa"?"Reset MFA":"Save changes"}</button></footer>
 </form></Modal>}
 </section>
}

