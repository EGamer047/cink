import {waitForOperation} from "../files/sourceRequest";
import {useEffect, useRef, useState} from "react";
import {Box, Button, Input, Stack, Text} from "@chakra-ui/react";
import {apiRequest} from "../api";
import {PasswordStrength} from "../PasswordStrengthMeter";
import {PasswordField} from "./SettingFields";

type Mode = "setup" | "change";

export function BackupPasswordControls({configured,mfa,critical,onSaved}:{configured:boolean;mfa:boolean;critical:boolean;onSaved:()=>Promise<void>}) {
 const [mode,setMode]=useState<Mode|null>(null);
 const [owner,setOwner]=useState(""),[code,setCode]=useState(""),[old,setOld]=useState("");
 const [password,setPassword]=useState(""),[confirm,setConfirm]=useState("");
 const [error,setError]=useState(""),[busy,setBusy]=useState(false);
 const dialog=useRef<HTMLDialogElement>(null);
 useEffect(()=>{if(mode)dialog.current?.showModal()},[mode]);
 function close(){
  if(busy)return;
  setMode(null);setOwner("");setCode("");setOld("");setPassword("");setConfirm("");setError("");
 }
 async function save(){
  if(password!==confirm){setError("The new backup passwords do not match.");return}
  if(password.length<12||password.length>1024){setError("Use a backup password of 12–1024 characters.");return}
  setBusy(true);setError("");
  try {
   await waitForOperation(()=>apiRequest("settings/backup-password","PUT",{...(critical?{password:owner,code}:{}),new_password:password,...(mode==="change"?{old_password:old}:{})}));
   await onSaved();setBusy(false);setMode(null);setOwner("");setCode("");setOld("");setPassword("");setConfirm("");
  }catch(e){setError((e as Error).message);setBusy(false)}
 }
 return <Box className="cink-backup-card"><Stack gap="3" className="backup-card-content backup-password-content">
  <Text as="h3" fontWeight="bold">Backup password</Text>
  <Text className="settings-restore-warning" role="note">Use a dedicated password to encrypt recovery archives. Keep it somewhere safe. You will need the password used when each archive was created to restore it.</Text>
  <Text fontWeight="semibold">{configured?"Backup encryption configured":"Backup password not configured"}</Text>
  <Box display="flex" gap="2" flexWrap="wrap">
   <Button alignSelf="start" onClick={()=>setMode(configured?"change":"setup")}>{configured?"Change backup password":"Set up backup password"}</Button>
  </Box>
  {mode&&<dialog aria-label={mode==="setup"?"Set up backup password":"Change backup password"} ref={dialog} className="settings-recovery-dialog backup-password-dialog" onCancel={e=>{e.preventDefault();close()}}>
   <header className="settings-recovery-dialog-header"><Text fontSize="xl" fontWeight="bold">{mode==="setup"?"Set up backup password":"Change backup password"}</Text>
    <Button variant="outline" size="sm" aria-label="Close dialog" onClick={close}><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg></Button></header>
   <form onSubmit={e=>{e.preventDefault();void save()}}><Stack gap="3" className="settings-recovery-dialog-body">
    {mode==="change"&&<Text className="info-note">Changing the password affects future backups. Existing archives still require their original password.</Text>}
    {mode==="change"&&<PasswordField label="Current backup password" name="old_password" autoComplete="off" value={old} set={setOld}/>}
    <PasswordField label="New backup password" name="new_password" autoComplete="new-password" value={password} set={setPassword}/>
    <PasswordField label="Confirm backup password" name="confirm_password" autoComplete="new-password" value={confirm} set={setConfirm}/>
    <PasswordStrength value={password} confirm={confirm}/>
    {critical&&<><PasswordField label="Current Cink Stor login password" name="password" value={owner} set={setOwner}/>
    {mfa&&<label>Authenticator or recovery code<Input autoComplete="one-time-code" required value={code} onChange={e=>setCode(e.target.value)}/></label>}</>}
    {error&&<Text role="alert">{error}</Text>}
    <footer className="settings-recovery-dialog-footer"><Button type="button" variant="outline" onClick={close}>Cancel</Button><Button type="submit" disabled={busy}>{busy?"Saving…":"Save backup password"}</Button></footer>
   </Stack></form>
  </dialog>}
 </Stack></Box>;
}

