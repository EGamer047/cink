let settingsTab=6,settingsData=null,settingsLogs=[],settingsLoading=false,settingsSearch=''
let appDetails=null,resourceData=null,usageData=null,logFilter='',logType='all'
const palettes={mint:'#54dcba',ocean:'#75b2ff',violet:'#b299ff',amber:'#f7bd67',rose:'#fa83b3',teal:'#42c9d1',indigo:'#939dff',lime:'#a6d66f'}
const zones=()=>[...new Set(['UTC',settingsData?.timezone,...(Intl.supportedValuesOf?.('timeZone')||['Asia/Colombo','Europe/London','America/New_York'])].filter(Boolean))].sort()
const settingTabs=['General','User Profile','Notifications','Logs','Theme','App Details','All Settings']
const panel=()=>document.querySelector('#settings-panel')
function settingsPage(){
 if(!settingsData&&!settingsLoading)loadSettings()
 return `<div class="settings-layout"><div class="settings-nav">
 <label class="settings-search">Search settings<input id="settings-search" type="search" placeholder="Search settings…" value="${esc(settingsSearch)}" aria-label="Search visible settings"></label>
 <small id="settings-search-status" role="status"></small>
 <div class="settings-tabs" role="tablist" aria-label="Settings sections">${[6,0,1,2,3,4,5].map(i=>`<button role="tab" aria-selected="${i===settingsTab}" data-setting="${i}">${settingTabs[i]}</button>`).join('')}</div></div><article id="settings-panel" role="tabpanel">${settingsData?settingsContent():'Loading settings…'}</article></div>`
}
function filterSettings(){
 const query=settingsSearch.trim().toLowerCase()
 const groups=[...document.querySelectorAll('#settings-panel .settings-group')]
 let matches=0
 for(const group of groups){
  group.querySelectorAll('mark.setting-match').forEach(mark=>{
   const parent=mark.parentNode
   mark.replaceWith(document.createTextNode(mark.textContent))
   parent.normalize()
  })
  group.querySelectorAll('.setting-match-field').forEach(el=>el.classList.remove('setting-match-field'))
  const copy=group.cloneNode(true)
  copy.querySelectorAll('option,select,textarea,#log-entries,#resource-panel,#sync-usage').forEach(el=>el.remove())
  const text=copy.textContent.toLowerCase()
  const visible=!query||query.split(/\s+/).every(word=>text.includes(word))
  group.hidden=!visible
  if(visible){
   matches++
   if(query){group.open=true;highlightSettings(group,query.split(/\s+/))}
  }
 }
 const status=$('#settings-search-status')
 if(status)status.textContent=query?matches+' matching section'+(matches===1?'':'s'):''
 const empty=$('#settings-no-results')
 if(empty)empty.hidden=!query||matches>0
}
function highlightSettings(group,terms){
 const walker=document.createTreeWalker(group,NodeFilter.SHOW_TEXT,{
  acceptNode(node){
   return node.parentElement?.closest('select,option,textarea,script,style,#log-entries,#resource-panel,#sync-usage')
    ?NodeFilter.FILTER_REJECT:NodeFilter.FILTER_ACCEPT
  }
 })
 const nodes=[]
 while(walker.nextNode())nodes.push(walker.currentNode)
 for(const node of nodes){
  const value=node.textContent,lower=value.toLowerCase()
  let pos=0,fragment=null
  while(pos<value.length){
   let start=-1,term=''
   for(const word of terms){
    const index=lower.indexOf(word,pos)
    if(index>=0&&(start<0||index<start||(index===start&&word.length>term.length))){start=index;term=word}
   }
   if(start<0)break
   if(!fragment)fragment=document.createDocumentFragment()
   fragment.append(document.createTextNode(value.slice(pos,start)))
   const mark=document.createElement('mark')
   mark.className='setting-match'
   mark.textContent=value.slice(start,start+term.length)
   fragment.append(mark)
   const field=node.parentElement?.closest('label,button')
   if(field&&group.contains(field))field.classList.add('setting-match-field')
   pos=start+term.length
  }
  if(fragment){fragment.append(document.createTextNode(value.slice(pos)));node.replaceWith(fragment)}
 }
}
async function loadSettings(){
 if(!signedIn)return
 settingsLoading=true
 try{
 ;[settingsData,authState]=await Promise.all([api('settings'),api('auth/session')])
 idleMinutes=settingsData.idle_minutes??5
 if(page===4&&panel())panel().innerHTML=settingsContent()
 filterSettings()
 loadUsage()
 if(page===4&&settingsTab===6){loadLogs();loadResources()}
 updateProfile()
 }catch(e){message(e.message,'error')}
 finally{settingsLoading=false}
}
async function loadUsage(){
 try{
  usageData=await api('settings/usage')
  if($('#sync-usage'))$('#sync-usage').innerHTML=usageContent()
 }catch{if($('#sync-usage'))$('#sync-usage').textContent='Usage statistics unavailable.'}
}
function metricCard(symbol,color,label,value,detail=''){
 return `<div class="metric-card" style="--metric-color:var(--${color})"><span class="metric-icon">${icon(symbol)}</span><div><small>${esc(label)}</small><strong>${esc(value)}</strong>${detail?`<small>${esc(detail)}</small>`:''}</div></div>`
}
function usageContent(){
 return usageData?[
  metricCard('download','blue','Data transferred',formatBytes(usageData.bytes)),
  metricCard('file','purple','Files copied',usageData.files),
  metricCard('Cink','mint','Sync runs',usageData.runs)
 ].join(''):'Loading usage statistics…'
}
function settingsContent(tab=settingsTab){
 const d=settingsData
 switch(tab){
 case 0:return `<h2>General</h2><p>Configure the time zone used by schedules and activity.</p>
 <form id="general-form" class="settings-form"><label>Application time zone<select name="timezone" required>${zones().map(z=>`<option value="${esc(z)}" ${z===d.timezone?'selected':''}>${esc(z.replaceAll('_',' '))}</option>`).join('')}</select></label>
 <small>Scheduled jobs and activity use this time zone.</small>
 <label>Automatic sign out<select name="idle_minutes">${[...new Set([0,1,5,10,15,30,60,d.idle_minutes])].filter(v=>v!=null).sort((a,b)=>a-b).map(v=>`<option value="${v}" ${v===d.idle_minutes?'selected':''}>${v?v+' minutes':'Never'}</option>`).join('')}</select></label>
 <small>Background syncs continue after sign out.</small>
 <label>Clock time format<select name="clock_hours">${[['auto','System default'],['12','12-hour'],['24','24-hour']].map(([v,l])=>`<option value="${v}" ${(d.clock_hours||'auto')===v?'selected':''}>${l}</option>`).join('')}</select></label>
 <label>Clock date format<select name="clock_date">${[['short','Short date'],['long','Long date'],['iso','YYYY-MM-DD']].map(([v,l])=>`<option value="${v}" ${(d.clock_date||'short')===v?'selected':''}>${l}</option>`).join('')}</select></label>
 <label class="switch"><input type="checkbox" name="dashboard_show_manual" ${d.dashboard_show_manual?'checked':''}><span class="switch-track" aria-hidden="true"></span>Show manual sync jobs on the dashboard</label>
 <small>When enabled, the Schedules card becomes Sync Jobs and includes manual jobs.</small>
 <button class="primary">Save general settings</button></form>
 <div class="box"><h3>Lifetime sync usage</h3><small>Across all sync jobs. Transfer size includes partial transfers.</small><div id="sync-usage" class="usage-grid">${usageContent()}</div></div>`
 case 1:return `<h2>User Profile</h2><p>Manage your Cink account and sign-in security.</p>
 <form id="username-form" class="settings-form">${field('Username','username',authState?.username,'required minlength="3" maxlength="64" autocomplete="username"')}
 <label>Confirm password<input type="password" name="password" autocomplete="current-password" required></label>
 <button class="primary">Save username</button></form>
 <div class="box account-security"><h3>Account security</h3>
 <div class="row"><button data-account>${icon('sftp')} Change password</button><button data-signout>${icon('logout')} Sign out</button></div>
 <hr><b>Authenticator MFA · ${authState?.mfa_enabled?'Enabled':'Disabled'}</b>
 <p>Use a time-based authenticator and one-time recovery codes.</p>
 <div class="row"><button ${authState?.mfa_enabled?'data-mfa-disable':'data-mfa-setup'}>${authState?.mfa_enabled?'Disable MFA':'Set up MFA'}</button>
 ${authState?.mfa_enabled?'<button data-revoke-devices>Forget trusted devices</button>':''}</div></div>`
 case 2:return `<h2>Notifications</h2><p>Connect services and choose which sync events to send.</p>
 <section class="notification-section"><h3>Integration configuration</h3>
 <p>Save each integration before sending a test message.</p>
 ${['telegram','gotify'].map(p=>{const n=d.notifications[p]||{};return `<form class="box notice-form" data-provider="${p}"><header><h3>${p==='telegram'?'Telegram':'Gotify'}</h3><small>${n.configured?'Token saved':'Not configured'}</small></header>
 <label><input name="enabled" type="checkbox" ${n.enabled?'checked':''}>Enable integration</label>
 ${p==='telegram'?'<p>Create a bot with BotFather, start a chat with it, and enter the bot token and destination chat ID.</p>':field('Server URL','url',n.url,'type="url" placeholder="https://gotify.example.com"')}
 ${p==='telegram'?field('Chat ID','target',n.target,'placeholder="e.g. 123456789"'):''}
 ${field(n.configured?'Token · leave blank to keep':p==='telegram'?'Bot token':'Application token','token','','type="password" autocomplete="new-password"')}
 <div class="row"><button class="primary">Save integration</button><button type="button" data-test-notice="${p}" ${n.configured?'':'disabled'}>Send test</button></div></form>`}).join('')}</section>
 <section class="notification-section"><h3>Notification types</h3><p>Selected events are sent to every enabled integration.</p>
 <form id="notice-types-form" class="box">
 ${[['success','Sync completed'],['error','Sync or analysis failed'],['analyzed','Analysis completed'],['cancelled','Run cancelled']].map(([v,l])=>`<label><input type="checkbox" name="types" value="${v}" ${(d.notification_types||['success','error']).includes(v)?'checked':''}>${l}</label>`).join('')}
 <button class="primary">Save notification types</button></form></section>`
 case 3:return `<header><h2>Application and sync logs</h2><button data-log-refresh>Refresh</button></header>
 <p>Recent application events and completed sync logs.</p>
 <div class="log-filters"><label>Search<input id="log-search" placeholder="Search events or runs" value="${esc(logFilter)}"></label>
 <label>Type<select id="log-type">${[['all','All activity'],['events','Application'],['runs','Sync runs'],['errors','Errors']].map(([v,l])=>`<option value="${v}" ${logType===v?'selected':''}>${l}</option>`).join('')}</select></label></div>
 <div class="log-list" id="log-entries">${logEntries()}</div>`
 case 4:return `<h2>Theme</h2><p>Choose an accent palette for each appearance.</p>
 ${['dark','light'].map(t=>`<div class="box"><h3>${t==='dark'?'Dark':'Light'} theme</h3><div class="palette-grid">${Object.entries(palettes).map(([c,color])=>`<button class="palette-card" style="--swatch:${color}" data-palette="${t}:${c}" aria-pressed="${(localStorage.getItem('palette-'+t)||'mint')===c}"><i></i>${c}</button>`).join('')}
 <button class="palette-card" style="--swatch:${localStorage.getItem('custom-'+t)||'#54dcba'}" data-palette="${t}:custom" aria-pressed="${localStorage.getItem('palette-'+t)==='custom'}"><i></i>Custom</button></div>
 <label class="custom-color">Custom accent <input type="color" data-custom-theme="${t}" value="${localStorage.getItem('custom-'+t)||(t==='dark'?'#54dcba':'#087961')}"></label></div>`).join('')}`
 case 5:return `<h2>App Details</h2><div class="box"><b>Cink</b><p>Version ${esc(d.version)} · Schema ${appDetails?.schema_version||'…'}</p>
 <small>${appDetails?Object.entries(appDetails.records).map(([k,v])=>v+' '+k).join(' · '):'Loading application details…'}</small></div>
 <div class="box"><h3>System resources</h3><div id="resource-panel">${resourceContent()}</div></div>
 <div class="box"><h3>Updates</h3><p>Check the installed version and update availability.</p><button data-check-updates>Check for updates</button><button data-install-update hidden>Install update</button><p id="update-result" role="status"></p></div>
 <div class="box"><h3>Database backup</h3><p>Download a consistent SQLite snapshot. Keep the credential key separately to restore it.</p>
 <button data-backup>Download backup</button><p id="backup-result" role="status"></p>
 <small>Restore to a new database using the maintenance command in the README.</small></div>`
 case 6:return `<h2>All Settings</h2><p>Browse settings by section.</p>${settingTabs.slice(0,6).map((name,i)=>`<details class="settings-group" open><summary>${name}</summary><div>${settingsContent(i)}</div></details>`).join('')}<p id="settings-no-results" hidden>No matching settings found.</p>`
 }
}
function updateProfile(){
 const b=document.querySelector('#profile-button')
 if(b)b.title=authState?.username||'User profile'
}
async function loadLogs(){
 if(!signedIn)return
 const [events,history]=await Promise.all([api('logs'),api('runs')])
 settingsLogs=events
 runs=history
 if(page===4&&[3,6].includes(settingsTab)&&$('#log-entries'))$('#log-entries').innerHTML=logEntries()
}
function friendlyEvent(message){
 const old=message.match(/^Cink ([a-f0-9]{8}) (.+)$/i)
 if(!old)return message.replace('Application started','Cink service started.')
 const name=jobs.find(j=>j.id.startsWith(old[1]))?.name||'Deleted sync job'
 const action=old[2].replace('finished: success','completed').replace('finished: error','failed')
  .replace('started sync','sync started').replace('started analysis','analysis started')
 return name+' · '+action
}
function logEntries(){
 const entries=[
  ...settingsLogs.map(l=>({time:l.ts,type:'events',level:l.level,text:friendlyEvent(l.message)})),
  ...runs.map(r=>({time:r.start,type:'runs',level:r.status,text:jobName(r),id:r.id}))
 ].filter(l=>(logType==='all'||logType===l.type||logType==='errors'&&['error','interrupted'].includes(l.level))
  &&(l.text+' '+l.level).toLowerCase().includes(logFilter.toLowerCase())).sort((a,b)=>b.time-a.time)
 let day=''
 return entries.map(l=>{
  const date=new Date(l.time*1000).toLocaleDateString(undefined,{timeZone:zone,weekday:'short',day:'numeric',month:'long',year:'numeric'})
  const heading=date!==day?`<h3 class="log-day">${esc(date)}</h3>`:''
  day=date
  return `${heading}<div class="log-entry"><span class="log-badge ${['error','interrupted'].includes(l.level)?'error':l.level==='success'?'success':''}">${esc(labels[l.level]||({info:'Info',warning:'Warning',error:'Error'}[l.level])||l.level)}</span>
 <div class="grow"><b>${esc(l.text)}</b><small>${esc(stamp(l.time))} · ${l.type==='runs'?'Sync run':'Application'}</small></div>
 ${l.id?btn('Details','logs '+l.id,'link','info'):''}</div>`
 }).join('')||'<p>No matching log entries.</p>'
}
function resourceContent(){
 if(!resourceData)return '<p>Loading resource usage…</p>'
 const r=resourceData
 const pct=r.memory_limit?Math.min(100,100*r.memory_bytes/r.memory_limit):null
 const uptime=Math.floor(r.uptime_seconds/60)
 return `<div class="resource-grid">
 ${metricCard('cpu','purple','CPU · '+r.scope,r.cpu_percent==null?'Sampling…':r.cpu_percent.toFixed(1)+'%',r.cpu_cores+' available cores')}
 ${metricCard('memory','blue','Memory · '+r.scope,r.memory_bytes==null?'Unavailable':formatBytes(r.memory_bytes),pct==null?'Working set':'of '+formatBytes(r.memory_limit))}
 ${metricCard('download','mint','Network receive · '+r.network_scope,r.network_received_per_second==null?'Sampling…':formatBytes(r.network_received_per_second)+'/s')}
 ${metricCard('upload','gold','Network transmit · '+r.network_scope,r.network_sent_per_second==null?'Sampling…':formatBytes(r.network_sent_per_second)+'/s')}</div>
 ${r.memory_raw_bytes==null?'':`<small>Container total ${formatBytes(r.memory_raw_bytes)} · File cache ${r.memory_file_cache_bytes==null?'unavailable':formatBytes(r.memory_file_cache_bytes)} · Process RSS ${r.process_memory_bytes==null?'unavailable':formatBytes(r.process_memory_bytes)}</small>`}
 <small>${esc(r.platform)} · ${esc(r.architecture)} · Python ${esc(r.python)} · Uptime ${Math.floor(uptime/60)}h ${uptime%60}m</small>
 ${appDetails?`<small>Data disk ${formatBytes(appDetails.disk.used)} used of ${formatBytes(appDetails.disk.total)}</small>`:''}`
}
async function loadResources(){
 if(!signedIn||page!==4||![5,6].includes(settingsTab))return
 try{
  const [details,resources]=await Promise.all([api('settings/details'),api('settings/resources')])
  appDetails=details;resourceData=resources
  if(page===4&&[5,6].includes(settingsTab)){
   const el=$('#resource-panel')
   if(el)el.innerHTML=resourceContent()
   const heading=panel()?.querySelector('.box b')
   if(heading&&heading.textContent==='Cink'){
    heading.parentElement.querySelector('p').textContent='Version '+details.version+' · Schema '+details.schema_version
    heading.parentElement.querySelector('small').textContent=Object.entries(details.records).map(([k,v])=>v+' '+k).join(' · ')
   }
  }
 }catch{}
}
function applyPalette(){
 for(const t of ['dark','light']){
  document.documentElement.dataset[t+'Palette']=localStorage.getItem('palette-'+t)||'mint'
  const custom=localStorage.getItem('custom-'+t)
  if(custom&&/^#[0-9a-f]{6}$/i.test(custom))document.documentElement.style.setProperty('--custom-'+t,accessibleAccent(custom,t))
 }
}
function accessibleAccent(hex,theme){
 let rgb=[1,3,5].map(i=>parseInt(hex.slice(i,i+2),16))
 const lum=a=>a.map(v=>{v/=255;return v<=.04045?v/12.92:((v+.055)/1.055)**2.4}).reduce((n,v,i)=>n+v*[.2126,.7152,.0722][i],0)
 const bg=lum(theme==='dark'?[20,26,38]:[255,255,255])
 for(let i=0;i<25;i++){
  const l=lum(rgb)
  if((Math.max(l,bg)+.05)/(Math.min(l,bg)+.05)>=4.5)break
  rgb=rgb.map(v=>Math.round(v+(theme==='dark'?255-v:-v)*.1))
 }
 return '#'+rgb.map(v=>v.toString(16).padStart(2,'0')).join('')
}
applyPalette()
document.addEventListener('click',async e=>{
 const b=e.target.closest('[data-setting],[data-palette],[data-test-notice],[data-log-refresh],[data-check-updates],[data-install-update],[data-backup],[data-account],[data-signout],[data-mfa-setup],[data-mfa-disable],[data-revoke-devices],#profile-button')
 if(!b)return
 e.stopPropagation()
 try{
 if(b.id==='profile-button'){page=4;settingsTab=1;drawer(false);render();if(!settingsData)await loadSettings();return}
 if(b.hasAttribute('data-setting')){
 settingsSearch='';settingsTab=+b.dataset.setting;render()
 if([3,6].includes(settingsTab))await loadLogs()
 if([5,6].includes(settingsTab))await loadResources()
 }
 if(b.hasAttribute('data-account'))await changeAccount()
 if(b.hasAttribute('data-signout'))await signOut()
 if(b.hasAttribute('data-mfa-setup'))await setupMfa()
 if(b.hasAttribute('data-mfa-disable'))disableMfa()
 if(b.hasAttribute('data-revoke-devices')&&await confirmApp('Forget trusted devices?','All devices will require MFA at their next sign in.')){
 await api('auth/devices/revoke','POST');message('Trusted devices forgotten.')
 }
 if(b.dataset.palette){
 const [t,c]=b.dataset.palette.split(':');localStorage.setItem('palette-'+t,c);applyPalette();panel().innerHTML=settingsContent()
 }
 if(b.dataset.testNotice){await api('settings/notifications/'+b.dataset.testNotice+'/test','POST');message('Test notification sent')}
 if(b.hasAttribute('data-log-refresh'))await loadLogs()
 if(b.hasAttribute('data-check-updates')){
 const info=await api('settings/check-updates','POST').catch(err=>({error:err.message}))
 document.querySelector('#update-result').textContent=info.error||('Installed '+info.installed+' · Latest '+info.latest+(info.update_available?' · Update available':' · Up to date'))
 document.querySelector('[data-install-update]').hidden=!(info.update_available&&info.install_available)
 }
 if(b.hasAttribute('data-install-update')&&await confirmApp('Install update?','Cink will restart. Finish active syncs and back up the app data and credential key before updating.')){
 const result=document.querySelector('#update-result')
 b.disabled=true
 try{
  await api('settings/install-update','POST')
  result.textContent='Updating Cink. This page will reconnect after the restart.'
  const poll=async()=>{
   try{
    const response=await fetch('/api/settings/update-status',{headers:{'X-Cink-Request':'1'}})
    if(!response.ok)throw Error()
    const state=await response.json()
    if(state.status==='completed'){location.reload();return}
    if(state.status==='failed'){result.textContent=state.message||'Update failed.';b.disabled=false;return}
   }catch{}
   setTimeout(poll,3000)
  }
  setTimeout(poll,3000)
 }catch(err){result.textContent=err.message;b.disabled=false}
 }
 if(b.hasAttribute('data-backup')){
  b.disabled=true
  try{
   const res=await fetch('/api/settings/backup',{method:'POST',headers:{'X-Cink-Request':'1'}})
   if(!res.ok)throw Error('Backup failed')
   const url=URL.createObjectURL(await res.blob()),link=document.createElement('a')
   link.href=url;link.download='cink-backup.sqlite3';link.click()
   setTimeout(()=>URL.revokeObjectURL(url),60000)
   $('#backup-result').textContent='Backup downloaded. Store the credential key separately.'
  }finally{b.disabled=false}
 }
 }catch(err){message(err.message,'error')}
})
document.addEventListener('input',e=>{
 if(e.target.id==='settings-search'){
  settingsSearch=e.target.value
  if(settingsSearch.trim()&&settingsTab!==6&&settingsData){
   settingsTab=6
   panel().innerHTML=settingsContent()
   document.querySelectorAll('[data-setting]').forEach(b=>b.setAttribute('aria-selected',String(+b.dataset.setting===6)))
   loadLogs();loadResources()
  }
  filterSettings()
 }
 if(e.target.id==='log-search'){logFilter=e.target.value;$('#log-entries').innerHTML=logEntries()}
 if(e.target.dataset.customTheme){
  const t=e.target.dataset.customTheme
  localStorage.setItem('custom-'+t,e.target.value)
  localStorage.setItem('palette-'+t,'custom')
  applyPalette()
 }
})
document.addEventListener('change',e=>{
 if(e.target.id==='log-type'){logType=e.target.value;$('#log-entries').innerHTML=logEntries()}
 if(e.target.dataset.customTheme&&panel())panel().innerHTML=settingsContent()
})
setInterval(loadResources,3000)
setInterval(()=>{
 if(signedIn&&page===4&&[3,6].includes(settingsTab)&&!document.hidden)loadLogs().catch(()=>{})
},5000)
document.addEventListener('submit',async e=>{
 const f=e.target
 if(!f.matches('#general-form,#profile-form,#username-form,.notice-form,#notice-types-form'))return
 e.preventDefault()
 const data=Object.fromEntries(new FormData(f))
 if(f.id==='general-form')data.dashboard_show_manual=f.elements.dashboard_show_manual.checked
 try{
 if(f.id==='username-form'){
  authState=await api('auth/username','POST',data)
 }else if(f.id==='notice-types-form'){
  await api('settings/notification-types','PUT',{types:new FormData(f).getAll('types')})
 }else if(f.matches('.notice-form')){
 data.enabled=!!data.enabled
 await api('settings/notifications/'+f.dataset.provider,'PUT',data)
 }else await api('settings/'+(f.id==='general-form'?'general':'profile'),'PUT',data)
 await loadSettings()
 await refresh()
 message('Settings saved')
 }catch(err){message(err.message,'error')}
})
document.addEventListener('DOMContentLoaded',()=>{
 document.querySelector('#profile-button').innerHTML='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="12" cy="8" r="4"/><path d="M4 21v-2a8 8 0 0 1 16 0v2"/></svg>'
 loadSettings()
})
document.addEventListener('click',e=>{
 if(e.target.closest('[data-local-directories]')){
 page=2
 render()
 directoryForm()
 }
})

