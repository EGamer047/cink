let authState=null
let idleMinutes=5,lastActivity=0,activitySent=0,activityTimer
function lockSession(){
 signedIn=false
 window.dispatchEvent(new Event('cink-legacy-lock'))
 legacyThemeUser=null
 pendingUserTheme=null
 authState=null
 jobs=[];sources=[];mounts=[];runs=[];active=[];liveProgress={};dashboardData=null
 seenRunStates=null
 settingsData=null;settingsLogs=[];appDetails=null;resourceData=null
 changelogData=null;changelogPopupShown=false
 hideChartTip()
 document.body.classList.add('auth-locked')
 document.querySelectorAll('dialog[open]').forEach(d=>d.close())
 showAuth('login')
}
let enrollmentPassword=''
function showAuth(mode){
 const panel=$('#auth-panel')
 const change=mode==='change',mfa=mode==='mfa'
 let restored=false
 try{restored=sessionStorage.getItem('cink-restore-signin')==='yes'}catch{}
 panel.innerHTML=`<div class="auth-brand"><img src="/static/cink.svg" width="42" alt=""> Cink</div>
 <h1>${change?'Change your password':mfa?'Verify your sign in':'Sign in'}</h1>
 <p>${change?'Choose a new password to continue.':mfa?'Enter an authenticator or recovery code.':'Sign in to manage your Cink workspace.'}</p>
 ${restored&&!change&&!mfa?'<div class="restore-account-warning" role="status"><b>Backup restored</b><p>Sign in with the username and password from the backup. Use its MFA method if prompted. The account created during fresh setup has been replaced.</p></div>':''}
 <form id="auth-form">
 ${mfa?'<label>Verification code<input name="code" autocomplete="one-time-code" required autofocus></label><label class="remember-device"><input type="checkbox" name="remember_device">Remember this device for 14 days</label><small>Use only on a private device.</small>':
 change?`<label>Username<input name="username" value="${esc(authState?.username||'admin')}" autocomplete="username" required></label>
 <label>Current password<input type="password" name="current_password" autocomplete="current-password" required></label>
 <label>New password<input type="password" name="password" minlength="12" autocomplete="new-password" required></label>
 <label>Confirm new password<input type="password" name="confirm" minlength="12" autocomplete="new-password" required></label><div class="password-strength" role="status"><div class="strength-track"><span></span></div><small>Password strength · Enter a password</small></div>`:
 `<label>Username<input name="username" autocomplete="username" required autofocus></label>
 <label>Password<input type="password" name="password" autocomplete="current-password" required></label>`}
 <p role="alert"></p><button class="primary">${change?'Save password':mfa?'Verify':'Sign in'}</button>
 ${change||mfa?'<button type="button" class="auth-back">Sign out</button>':''}</form>`
 const f=panel.querySelector('form')
 if(change)wirePasswordStrength(f)
 f.onsubmit=async e=>{
  e.preventDefault()
  const b=f.querySelector('button'),data=Object.fromEntries(new FormData(f))
  b.disabled=true
  try{
   if(change&&data.password!==data.confirm)throw Error('Passwords do not match.')
   delete data.confirm
   authState=await api('auth/'+(change?'password':mfa?'mfa':'login'),'POST',data)
   if(data.password)enrollmentPassword=data.password
   enterSession(authState)
  }catch(err){f.querySelector('[role=alert]').textContent=err.message}
  finally{b.disabled=false}
 }
 panel.querySelector('.auth-back')?.addEventListener('click',signOut)
}
function enterSession(state){
 if(state.mfa_required){showAuth('mfa');return}
 if(!state.authenticated){showAuth('login');return}
 if(state.must_change){showAuth('change');return}
 if(state.force_mfa&&!state.mfa_enabled){showRequiredMfa();return}
 guardUserRoute()
 applyUserNavigation()
 signedIn=true
 window.dispatchEvent(new Event('cink-legacy-session'))
 try{sessionStorage.removeItem('cink-restore-signin')}catch{}
 markActivity()
 document.body.classList.remove('auth-locked')
 $('#auth-panel').replaceChildren()
 refresh()
 loadSettings()
 loadChangelog(true)
}
async function signOut(){
 try{await api('auth/logout','POST')}finally{authState=null;lockSession()}
}
function markActivity(){
 if(!signedIn)return
 if(Date.now()-lastActivity<1000)return
 lastActivity=Date.now()
 localStorage.setItem('cink-activity',String(lastActivity))
 const send=()=>{
  activityTimer=null
  if(!signedIn)return
  activitySent=Date.now()
  api('auth/activity','POST').catch(()=>{})
 }
 if(Date.now()-activitySent>=15000)send()
 else if(!activityTimer)activityTimer=setTimeout(send,15000-(Date.now()-activitySent))
}
for(const event of ['pointerdown','pointermove','keydown','wheel','touchstart'])
 document.addEventListener(event,markActivity,{passive:true,capture:true})
window.addEventListener('storage',e=>{if(e.key==='cink-activity')lastActivity=Number(e.newValue)||0})
setInterval(()=>{
 if(!signedIn||!idleMinutes)return
 const last=Math.max(lastActivity,Number(localStorage.getItem('cink-activity'))||0)
 if(last&&Date.now()-last>=idleMinutes*60000){
  signOut().then(()=>{$('#auth-panel [role=alert]').textContent='You were signed out after inactivity.'})
 }
},5000)
async function changeAccount(){
 const f=modal('Change account credentials',`
 <label>Username<input name="username" value="${esc(authState.username)}" autocomplete="username" required></label>
 <label>Current password<input type="password" name="current_password" autocomplete="current-password" required></label>
 <label>New password<input type="password" name="password" minlength="12" autocomplete="new-password" required></label>
 <label>Confirm new password<input type="password" name="confirm" minlength="12" autocomplete="new-password" required></label><div class="password-strength" role="status"><div class="strength-track"><span></span></div><small>Password strength · Enter a password</small></div>`,async data=>{
  if(data.password!==data.confirm)throw Error('Passwords do not match.')
  delete data.confirm
  authState=await api('auth/password','POST',data)
  await loadSettings()
  message('Account updated')
 })
 wirePasswordStrength(f)
}
async function setupMfa(){
 modal('Set up authenticator','<label>Confirm password<input name="password" type="password" autocomplete="current-password" required></label>',async data=>{
  const result=await api('auth/mfa/setup','POST',data)
  setTimeout(()=>confirmMfa(result),0)
 })
}
document.addEventListener('click',async e=>{
 const button=e.target.closest('[data-copy-setup]')
 if(!button)return
 const key=button.closest('details')?.querySelector('pre')?.textContent
 if(!key)return
 try{await navigator.clipboard.writeText(key);button.textContent='Copied'}
 catch{button.textContent='Select the key to copy'}
})
function confirmMfa(result){
 modal('Set up authenticator',`<div class="mfa-guide">
 <div><span>1</span><b>Install an authenticator</b><p>Use your preferred TOTP app or download 2FAS.</p><a href="https://2fas.com/download/" target="_blank" rel="noopener noreferrer">Download 2FAS ↗</a></div>
 <div><span>2</span><b>Scan this QR code</b><p>Open the app, tap + and choose Scan QR code.</p>
 <img class="mfa-qr" src="${esc(result.qr)}" alt="Authenticator enrollment QR code">
 <details><summary>Enter a setup key manually</summary><pre class="secret-key">${esc(result.secret)}</pre><button type="button" data-copy-setup>Copy setup key</button></details></div>
 <div><span>3</span><b>Verify your code</b><p>Enter the six-digit code shown in your app.</p></div></div>
 <label>Six-digit code<input name="code" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]{6}" required></label>`,async data=>{
  const response=await api('auth/mfa/confirm','POST',data)
  await loadSettings()
  setTimeout(()=>showRecoveryCodes(response.recovery_codes),0)
 })
}
function showRecoveryCodes(codes){
 const text=codes.join('\n')
 const f=modal('Save your recovery codes',`<p>Store these codes securely. Each works once.</p>
 <pre class="secret-key">${esc(text)}</pre>
 <div class="row"><button type="button" class="copy-codes">Copy codes</button><button type="button" class="print-codes">Print codes</button></div>
 <label class="remember-device"><input type="checkbox" class="codes-saved">I backed up my codes</label>`,async()=>{},'Close')
 const d=f.closest('dialog'),close=f.querySelector('.primary')
 d.querySelector('header button').hidden=true
 f.querySelector('footer [data-do="close"]').remove()
 close.disabled=true
 f.querySelector('.codes-saved').onchange=e=>close.disabled=!e.target.checked
 d.addEventListener('cancel',e=>e.preventDefault())
 f.querySelector('.copy-codes').onclick=async()=>{
  try{
   if(navigator.clipboard&&window.isSecureContext)await navigator.clipboard.writeText(text)
   else{
    const input=document.createElement('textarea')
    input.value=text;input.style.cssText='position:fixed;opacity:0'
    d.append(input);input.select()
    const copied=document.execCommand('copy');input.remove()
    if(!copied)throw Error('Copy unavailable')
   }
   message('Recovery codes copied.')
  }catch{message('Copy is unavailable here. Select the codes or print them.','warning')}
 }
 f.querySelector('.print-codes').onclick=()=>{
  const frame=document.createElement('iframe')
  frame.style.cssText='position:fixed;width:0;height:0;border:0'
  document.body.append(frame)
  const doc=frame.contentDocument
  const heading=doc.createElement('h1');heading.textContent='Cink recovery codes'
  const pre=doc.createElement('pre');pre.textContent=text
  doc.body.append(heading,pre)
  frame.contentWindow.focus();frame.contentWindow.print()
  setTimeout(()=>frame.remove(),60000)
 }
}
function disableMfa(){
 modal('Disable authenticator',`<label>Password<input type="password" name="password" autocomplete="current-password" required></label>
 <label>Authenticator or recovery code<input name="code" required></label>`,async data=>{
  await api('auth/mfa/disable','POST',data)
  await loadSettings()
  message('MFA disabled')
 })
}
document.addEventListener('DOMContentLoaded',async()=>{
 try{authState=await api('auth/session');enterSession(authState)}
 catch(err){showAuth('login');$('#auth-panel [role=alert]').textContent='Could not reach Cink.'}
})
function addPasswordPreviews(root){
 const inputs=[...(root.matches?.('input[type=password]')?[root]:[]),...root.querySelectorAll?.('input[type=password]')||[]]
 for(const input of inputs){
  if(input.dataset.previewReady)continue
  input.dataset.previewReady='true'
  const wrap=document.createElement('span');wrap.className='password-wrap'
  input.before(wrap);wrap.append(input)
  const b=document.createElement('button');b.type='button';b.className='password-preview'
  b.setAttribute('aria-label','Show password');b.innerHTML=icon('eye')
  b.onclick=()=>{
   const show=input.type==='password'
   input.type=show?'text':'password';b.innerHTML=icon(show?'eyeOff':'eye')
   b.setAttribute('aria-label',show?'Hide password':'Show password')
   b.setAttribute('aria-pressed',String(show))
  }
  wrap.append(b)
 }
}
new MutationObserver(records=>{
 for(const record of records)for(const node of record.addedNodes)if(node.nodeType===1)addPasswordPreviews(node)
}).observe(document.body,{childList:true,subtree:true})
addPasswordPreviews(document.body)

function showRequiredMfa(){
 const panel=$('#auth-panel')
 panel.innerHTML='<h1>Set up MFA</h1><p>Your administrator requires authenticator setup before continuing.</p><form><label>Current password<input type="password" name="password" autocomplete="current-password" required></label><p role="alert"></p><button class="primary">Set up authenticator</button><button type="button" class="auth-back">Sign out</button></form>'
 const form=panel.querySelector('form')
 form.elements.password.value=enrollmentPassword
 form.querySelector('.auth-back').onclick=signOut
 form.onsubmit=async e=>{
  e.preventDefault()
  try{
   const setup=await api('auth/mfa/setup','POST',{password:form.elements.password.value})
   enrollmentPassword=''
   panel.innerHTML='<h1>Set up MFA</h1><p>Scan this code with your authenticator app.</p><img class="mfa-qr" alt="Authenticator QR code" src="'+esc(setup.qr)+'"><details><summary>Enter setup key manually</summary><pre>'+esc(setup.secret)+'</pre><button type="button" data-copy-setup>Copy setup key</button></details><form><label>Six-digit code<input name="code" pattern="[0-9]{6}" autocomplete="one-time-code" required></label><p role="alert"></p><button class="primary">Verify</button></form>'
   const verify=panel.querySelector('form')
   verify.onsubmit=async event=>{
    event.preventDefault()
    try{
     const result=await api('auth/mfa/confirm','POST',{code:verify.elements.code.value})
     panel.innerHTML='<h1>Save recovery codes</h1><p>Store these codes securely. Each works once.</p><pre>'+esc(result.recovery_codes.join('\n'))+'</pre><label><input type="checkbox"> I saved my recovery codes</label><button class="primary" disabled>Continue</button>'
     const b=panel.querySelector('button');panel.querySelector('input').onchange=e=>b.disabled=!e.target.checked
     b.onclick=async()=>enterSession(await api('auth/session'))
    }catch(err){verify.querySelector('[role=alert]').textContent=err.message}
   }
  }catch(err){form.querySelector('[role=alert]').textContent=err.message}
 }
}
