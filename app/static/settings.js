let settingsTab=readRoute().section<0?6:readRoute().section,settingsData=null,settingsLogs=[],settingsRuns=[],settingsLoading=false,settingsSearch=''
let appDetails=null,resourceData=null,usageData=null,backupData=null,backupLoading=false,logFilter='',logType='all'
let changelogData=null,changelogLoading=false,changelogPopupShown=false,changelogAcknowledging=false
let logPage=1,logPageSize=20
const palettes={mint:'#54dcba',ocean:'#75b2ff',violet:'#b299ff',amber:'#f7bd67',rose:'#fa83b3',teal:'#42c9d1',indigo:'#939dff',lime:'#a6d66f'}
const zones=()=>[...new Set(['UTC',settingsData?.timezone,...(Intl.supportedValuesOf?.('timeZone')||['Asia/Colombo','Europe/London','America/New_York'])].filter(Boolean))].sort()
const settingTabs=['General','User Profile','Notifications','Logs','Theme','App Details','All Settings','Backups','Changelog']
const panel=()=>document.querySelector('#settings-panel')
function settingsPage(){
 if(!settingsData&&!settingsLoading)loadSettings()
 return `<div class="settings-layout"><div class="settings-nav">
 <label class="settings-search">Search settings<input id="settings-search" type="search" placeholder="Search settings…" value="${esc(settingsSearch)}" aria-label="Search visible settings"></label>
 <small id="settings-search-status" role="status"></small>
 <div class="settings-tabs" role="tablist" aria-label="Settings sections">${[6,0,1,2,7,3,4,5,8].map(i=>`<button role="tab" aria-selected="${i===settingsTab}" data-setting="${i}">${settingTabs[i]}${i===8&&changelogData?.unread?' <span class="changelog-badge">New</span>':''}</button>`).join('')}</div>
 <label class="settings-mobile-select">Settings section<select id="settings-section">${[6,0,1,2,7,3,4,5,8].map(i=>`<option value="${i}" ${i===settingsTab?'selected':''}>${settingTabs[i]}${i===8&&changelogData?.unread?' (New)':''}</option>`).join('')}</select></label></div><article id="settings-panel" role="tabpanel">${settingsData?settingsContent():'Loading settings…'}</article></div>`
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
 if(page===4&&[6,7].includes(settingsTab))loadBackupSettings()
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
 return `<div class="metric-card" style="--metric-color:var(--${color})"><div class="metric-title">${esc(label)}</div><div class="metric-value"><span class="metric-icon">${icon(symbol)}</span><strong>${esc(value)}</strong></div>${detail?`<small class="metric-detail">${esc(detail)}</small>`:''}</div>`
}
function usageContent(){
 return usageData?[
  metricCard('download','blue','Data transferred',formatBytes(usageData.bytes)),
  metricCard('file','purple','Files copied',usageData.files),
  metricCard('Cink','mint','Sync runs',usageData.runs)
 ].join(''):'Loading usage statistics…'
}
async function loadBackupSettings(){
 if(backupLoading)return
 backupLoading=true
 try{backupData=await api('settings/backups')}
 catch(err){backupData={error:err.message}}
 finally{
  backupLoading=false
  if(page===4&&[6,7].includes(settingsTab)&&panel()){
   panel().innerHTML=settingsContent()
   filterSettings()
  }
 }
}
function backupContent(){
 if(!backupData)return '<h2>Backups</h2><p>Loading backup settings…</p>'
 if(backupData.error)return `<h2>Backups</h2><p role="alert">${esc(backupData.error)}</p><button data-backup-refresh>Retry</button>`
 const s=backupData.settings,days=['Monday','Tuesday','Wednesday','Thursday','Friday','Saturday','Sunday']
 return `<h2>Backups</h2><p>Schedule recovery archives of your Cink database and credential key.</p>
 <div class="box"><h3>Backup location</h3><code>${esc(backupData.directory)}</code>
 <p>Each archive contains the encryption key in plain text. Restrict access to this folder and store transferred copies securely.</p></div>
 <form id="backup-settings-form" class="box settings-form">
 <h3>Automatic schedule</h3>
 <label class="switch"><input type="checkbox" name="enabled" ${s.enabled?'checked':''}><span class="switch-track" aria-hidden="true"></span>Enable automated backups</label>
 <label>Frequency<select name="frequency">${['daily','weekly','monthly'].map(v=>`<option value="${v}" ${s.frequency===v?'selected':''}>${v[0].toUpperCase()+v.slice(1)}</option>`).join('')}</select></label>
 <label data-backup-weekday ${s.frequency==='weekly'?'':'hidden'}>Day of week<select name="weekday">${days.map((v,i)=>`<option value="${i}" ${s.weekday===i?'selected':''}>${v}</option>`).join('')}</select></label>
 <label data-backup-monthday ${s.frequency==='monthly'?'':'hidden'}>Day of month<input name="month_day" type="number" min="1" max="28" value="${s.month_day}"></label>
 <label>Backup time<input name="time" type="time" required value="${esc(s.time)}"></label>
 <small>Time zone · ${esc(backupData.timezone)}</small>
 <label>Archives to keep<input name="retention" type="number" min="1" max="365" required value="${s.retention}"></label>
 <small>Older Cink-generated archives are removed after a successful backup.</small>
 <button class="primary">Save backup settings</button></form>
 <div class="box archive-panel"><header><h3>Recovery archives</h3><div class="row"><button data-backup-refresh>Refresh</button><button class="primary" data-backup-run>Back up now</button></div></header>
 ${backupData.last?`<p>Last attempt · ${esc(stamp(backupData.last.time))} · ${esc(backupData.last.status)}</p>`:''}
 ${backupData.archives.map(a=>`<div class="line"><div class="grow"><b>${esc(a.name)}</b><small>${esc(stamp(a.time))} · ${formatBytes(a.size)}</small></div><button data-stored-backup="${esc(a.name)}">Download</button></div>`).join('')||'<div class="archive-empty"><b>No recovery archives yet</b><p>Create an archive now or enable an automatic schedule above.</p></div>'}</div>`
}
function changelogContent(){
 if(!changelogData)return '<h2>Changelog</h2><p>Loading release notes…</p>'
 if(changelogData.error)return `<h2>Changelog</h2><p role="alert">${esc(changelogData.error)}</p><button data-retry-changelog>Retry</button>`
 return `<h2>Changelog</h2><p>Release notes for Cink.</p>
 <div class="changelog-list">${changelogData.releases.map(r=>`<details class="changelog-release" ${r.version===changelogData.version?'open':''}>
 <summary><span><strong>Cink ${esc(r.version)}</strong> ${r.version===changelogData.version?'<span class="changelog-badge">Current version</span>':''}</span>
 ${r.date?`<small>${esc(r.date)}</small>`:''}</summary>
 <p>${esc(r.summary)}</p>${Object.entries(r.changes||{}).map(([type,items])=>`<section><h3>${esc(type)}</h3><ul>${items.map(item=>`<li>${esc(item)}</li>`).join('')}</ul></section>`).join('')}</details>`).join('')}</div>`
}
async function loadChangelog(showPopup=false){
 if(!signedIn||changelogLoading)return
 changelogLoading=true
 try{
  changelogData=await api('changelog')
  if(changelogData.unread){
   const tab=document.querySelector('.settings-tabs [data-setting="8"]')
   if(tab&&!tab.querySelector('.changelog-badge'))tab.insertAdjacentHTML('beforeend',' <span class="changelog-badge">New</span>')
   const option=document.querySelector('#settings-section option[value="8"]')
   if(option)option.textContent='Changelog (New)'
  }
  if(page===4&&settingsTab===8&&panel())panel().innerHTML=changelogContent()
  if(showPopup&&changelogData.unread&&!changelogPopupShown)showWhatsNew()
 }catch(err){
  changelogData={error:err.message}
  if(page===4&&settingsTab===8&&panel())panel().innerHTML=changelogContent()
 }finally{changelogLoading=false}
}
async function acknowledgeChangelog(){
 if(!signedIn||!changelogData?.unread||changelogAcknowledging)return
 changelogAcknowledging=true
 try{
  const response=await fetch('/api/changelog/seen',{method:'POST',headers:{'Content-Type':'application/json','X-Cink-Request':'1'},body:JSON.stringify({version:changelogData.version})})
  if(!response.ok)throw Error('Could not mark the changelog as seen.')
  changelogData.unread=false
  document.querySelectorAll('.settings-tabs [data-setting="8"] .changelog-badge').forEach(b=>b.remove())
  const opt=document.querySelector('#settings-section option[value="8"]')
  if(opt)opt.textContent='Changelog'
 }catch(err){message(err.message,'error')}
 finally{changelogAcknowledging=false}
}
async function openChangelog(){
 setRoute(4,8);settingsSearch='';drawer(false);render()
 if(!changelogData||changelogData.error)await loadChangelog()
 await acknowledgeChangelog()
 window.scrollTo(0,0)
}
function showWhatsNew(){
 const release=changelogData?.releases.find(r=>r.version===changelogData.version)
 if(!release)return
 const existing=document.querySelector('dialog[open]')
 if(existing){
  existing.addEventListener('close',()=>{if(signedIn&&changelogData?.unread&&!changelogPopupShown)showWhatsNew()},{once:true})
  return
 }
 changelogPopupShown=true
 const d=document.createElement('dialog')
 d.className='app-dialog whats-new-dialog'
 const highlights=Object.values(release.changes||{}).flat().slice(0,4)
 d.innerHTML=`<header><h2>What’s new in Cink ${esc(release.version)}</h2><button aria-label="Close">${icon('close')}</button></header>
 <div class="whats-new-content"><p>${esc(release.summary)}</p><ul>${highlights.map(x=>`<li>${esc(x)}</li>`).join('')}</ul></div>
 <footer><button data-view-release>View full changelog</button><button class="primary" data-dismiss-release>Got it</button></footer>`
 d.querySelector('header button').onclick=()=>d.close()
 d.querySelector('[data-dismiss-release]').onclick=()=>d.close()
 d.querySelector('[data-view-release]').onclick=()=>{d.close();openChangelog()}
 d.addEventListener('close',()=>{d.remove();if(signedIn)acknowledgeChangelog()},{once:true})
 document.body.append(d);d.showModal()
}
function settingsContent(tab=settingsTab){
 const d=settingsData
 switch(tab){
 case 0:return `<h2>General</h2><p>Configure the time zone used by schedules and activity.</p>
 <form id="general-form" class="settings-form"><label>Application time zone<select name="timezone" required>${zones().map(z=>`<option value="${esc(z)}" ${z===d.timezone?'selected':''}>${esc(z.replaceAll('_',' '))}</option>`).join('')}</select></label>
 <small>Scheduled jobs and activity use this time zone.</small>
 <label>Automatic sign out<select name="idle_minutes">${[...new Set([0,1,5,10,15,30,60,d.idle_minutes])].filter(v=>v!=null).sort((a,b)=>a-b).map(v=>`<option value="${v}" ${v===d.idle_minutes?'selected':''}>${v?v+' minutes':'Never'}</option>`).join('')}</select></label>
 <small>Background syncs continue after sign out.</small>
 <fieldset class="segmented-setting"><legend>Clock time format</legend>${[['12','12-hour'],['24','24-hour']].map(([v,l])=>`<label><input type="radio" name="clock_hours" value="${v}" ${(d.clock_hours==='12'?'12':'24')===v?'checked':''}><span>${l}</span></label>`).join('')}</fieldset>
 <label>Clock date format<select name="clock_date">${[['short','Localized short'],['long','Localized long'],['iso','YYYY-MM-DD · 2026-12-20'],['dmy','DD/MM/YYYY · 20/12/2026'],['mdy','MM/DD/YYYY · 12/20/2026'],['dmy-dash','DD-MM-YYYY · 20-12-2026'],['day-month','20 Dec 2026'],['month-day','Dec 20, 2026']].map(([v,l])=>`<option value="${v}" ${(d.clock_date||'short')===v?'selected':''}>${l}</option>`).join('')}</select></label>
 <label class="switch"><input type="checkbox" name="dashboard_show_manual" ${d.dashboard_show_manual?'checked':''}><span class="switch-track" aria-hidden="true"></span>Show manual sync jobs on the dashboard</label>
 <small>When enabled, the Schedules card becomes Sync Jobs and includes manual jobs.</small>
 <button class="primary">Save general settings</button></form>
 <div class="box"><h3>Critical-action verification</h3>
 <label class="switch"><input type="checkbox" data-critical-verification ${d.critical_verification!==false?'checked':''}><span class="switch-track" aria-hidden="true"></span>Require verification for critical actions</label>
 <small>When enabled, backup and recovery actions require your password and an MFA code when MFA is configured. Changing this setting always requires verification.</small></div>
 <div class="box"><h3>Lifetime sync usage</h3><small>Across all sync jobs. Transfer size includes partial transfers.</small><div id="sync-usage" class="usage-grid">${usageContent()}</div></div>`
 case 1:return `<h2>User Profile</h2><p>Manage your Cink account and sign-in security.</p>
 <div class="box avatar-settings"><div id="avatar-preview">${avatarMarkup(d.avatar,authState?.username)}</div><div><h3>Profile image</h3><p>Use a generated icon or upload your own image.</p>
 <div class="row"><button type="button" data-avatar-action="generate">Generate icon</button><label class="upload-avatar">Upload image<input id="avatar-upload" type="file" accept="image/*"></label><button type="button" data-avatar-action="reset">Reset</button></div></div></div>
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
 ${p==='telegram'?'<p>Create a bot with BotFather, start a chat with it, and enter the bot token and destination chat ID. <a href="https://core.telegram.org/bots/tutorial" target="_blank" rel="noopener noreferrer">Telegram setup guide ↗</a></p>':'<p>Create an application in Gotify and copy its application token. <a href="https://gotify.net/docs/pushmsg" target="_blank" rel="noopener noreferrer">Gotify setup guide ↗</a></p>'+field('Server URL','url',n.url,'type="url" placeholder="https://gotify.example.com"')}
 ${p==='telegram'?field('Chat ID','target',n.target,'placeholder="e.g. 123456789"'):''}
 ${field(n.configured?'Token · leave blank to keep':p==='telegram'?'Bot token':'Application token','token','','type="password" autocomplete="new-password"')}
 <div class="row"><button class="primary">Save integration</button><button type="button" data-test-notice="${p}" ${n.configured?'':'disabled'}>Send test</button></div></form>`}).join('')}</section>
 <section class="notification-section"><h3>Notification types</h3><p>Selected events are sent to every enabled integration.</p>
 <form id="notice-types-form" class="box">
 ${[['success','Sync completed'],['error','Sync or analysis failed'],['analyzed','Analysis completed'],['cancelled','Run cancelled'],['backup_success','Backup completed'],['backup_error','Backup failed']].map(([v,l])=>`<label><input type="checkbox" name="types" value="${v}" ${(d.notification_types||['success','error','backup_success','backup_error']).includes(v)?'checked':''}>${l}</label>`).join('')}
 <button class="primary">Save notification types</button></form></section>`
 case 3:return `<header><h2>Application and sync logs</h2><button data-log-refresh>Refresh</button></header>
 <p>Recent application events and completed sync logs.</p>
 <div class="log-filters"><label>Search<input id="log-search" placeholder="Search events or runs" value="${esc(logFilter)}"></label>
 <label>Type<select id="log-type">${[['all','All activity'],['events','Application'],['runs','Sync runs'],['errors','Errors']].map(([v,l])=>`<option value="${v}" ${logType===v?'selected':''}>${l}</option>`).join('')}</select></label></div>
 <small>History is retained for 30 days, up to 2,000 application events and 2,000 completed runs. Lifetime usage totals are preserved.</small>
 <div class="log-list" id="log-entries">${logEntries()}</div>`
 case 4:return `<h2>Theme</h2><p>Choose an accent palette for each appearance.</p>
 ${['dark','light'].map(t=>`<div class="box"><h3>${t==='dark'?'Dark':'Light'} theme</h3><div class="palette-grid">${Object.entries(palettes).map(([c,color])=>`<button class="palette-card" style="--swatch:${color}" data-palette="${t}:${c}" aria-pressed="${(localStorage.getItem('palette-'+t)||'mint')===c}"><i></i>${c}</button>`).join('')}
 <button class="palette-card" style="--swatch:${localStorage.getItem('custom-'+t)||'#54dcba'}" data-palette="${t}:custom" aria-pressed="${localStorage.getItem('palette-'+t)==='custom'}"><i></i>Custom</button></div>
 <label class="custom-color">Custom accent <input type="color" data-custom-theme="${t}" value="${localStorage.getItem('custom-'+t)||(t==='dark'?'#54dcba':'#087961')}"></label></div>`).join('')}
 ${localStorage.getItem('windows95-unlocked')==='yes'?`<div class="box"><h3>Platform</h3><button data-platform="windows95" aria-pressed="${document.documentElement.dataset.theme==='windows95'}">Windows 95</button> <button data-platform="modern" aria-pressed="${document.documentElement.dataset.theme!=='windows95'}">Modern</button></div>`:''}`
 case 5:return `<h2>App Details</h2><div class="box"><b>Cink</b><p>Version ${esc(d.version)} · Schema ${appDetails?.schema_version||'…'}</p>
 <small>${appDetails?Object.entries(appDetails.records).map(([k,v])=>v+' '+k).join(' · '):'Loading application details…'}</small></div>
 <div class="box"><h3>Install Cink</h3><p>Use your browser's install option on a trusted HTTPS address. On iPhone or iPad, use Share → Add to Home Screen.</p><button data-install-pwa hidden>Install app</button></div>
 <div class="box"><h3>System resources</h3><div id="resource-panel">${resourceContent()}</div></div>
 <div class="box"><h3>Updates</h3><p>Check whether a newer version is available. Update the container through your Docker manager or deployment process.</p><div class="row"><button data-check-updates>Check for updates</button><button data-open-changelog>View changelog</button></div><p id="update-result" role="status"></p></div>
 <div class="box"><h3>Database recovery</h3><p>Export the database and its credential key together. The archive contains the key in plain text. Store it securely and separately from the server.</p>
 <div class="row"><button data-recovery-export>Download recovery archive</button><button data-backup>Download database only</button></div>
 <hr><h3>Restore a fresh installation</h3><p>Extract the archive, select its SQLite backup and enter the key from credential-key.txt.</p>
 <div class="restore-account-warning" role="note"><b>Use your old login after restoring</b><p>The backup contains your original username, password and MFA settings. Restoring signs you out and replaces the new installation’s login. Next time, enter the username and password from the backup, and use its authenticator or recovery code if asked.</p></div>
 <button data-recovery-restore>Restore backup</button><p id="backup-result" role="status"></p></div>`
 case 6:return `<h2>All Settings</h2><p>Browse settings by section.</p>${[0,1,2,3,4,5,7].map(i=>`<details class="settings-group" open><summary>${settingTabs[i]}</summary><div>${settingsContent(i)}</div></details>`).join('')}<p id="settings-no-results" hidden>No matching settings found.</p>`
 case 7:return backupContent()
 case 8:return changelogContent()
 }
}
function updateProfile(){
 const b=document.querySelector('#profile-button')
 if(b){b.title=authState?.username||'User profile';b.innerHTML=avatarMarkup(settingsData?.avatar,authState?.username)}
}
async function loadLogs(){
 if(!signedIn)return
 const [events,history]=await Promise.all([api('logs'),api('logs/runs')])
 settingsLogs=events
 settingsRuns=history
 const list=$('#log-entries')
 if(!interactionHeld()&&page===4&&[3,6].includes(settingsTab)&&list&&!list.contains(document.activeElement)){
  const html=logEntries()
  if(list.innerHTML!==html)list.innerHTML=html
 }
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
  ...settingsRuns.map(r=>({time:r.start,type:'runs',level:r.status,text:jobName(r),id:r.id}))
 ].filter(l=>(logType==='all'||logType===l.type||logType==='errors'&&['error','interrupted'].includes(l.level))
  &&(l.text+' '+l.level).toLowerCase().includes(logFilter.toLowerCase())).sort((a,b)=>b.time-a.time)
 let day=''
 const pages=Math.max(1,Math.ceil(entries.length/logPageSize))
 logPage=Math.min(logPage,pages)
 const visible=entries.slice((logPage-1)*logPageSize,logPage*logPageSize)
 return visible.map(l=>{
  const date=new Date(l.time*1000).toLocaleDateString(undefined,{timeZone:zone,weekday:'short',day:'numeric',month:'long',year:'numeric'})
  const heading=date!==day?`<h3 class="log-day">${esc(date)}</h3>`:''
  day=date
  return `${heading}<div class="log-entry"><span class="log-badge ${['error','interrupted'].includes(l.level)?'error':l.level==='success'?'success':''}">${esc(labels[l.level]||({info:'Info',warning:'Warning',error:'Error'}[l.level])||l.level)}</span>
 <div class="grow"><b>${esc(l.text)}</b><small>${esc(stamp(l.time))} · ${l.type==='runs'?'Sync run':'Application'}</small></div>
 ${l.id?btn('Details','logs '+l.id,'link','info'):''}</div>`
 }).join('')+(entries.length?`<div class="log-pagination">
 <label>Records per page<select id="log-page-size">${[20,50,100].map(n=>`<option ${n===logPageSize?'selected':''}>${n}</option>`).join('')}</select></label>
 <span>Page ${logPage} of ${pages} · ${entries.length} records</span>
 <div class="row"><button data-log-page="${logPage-1}" ${logPage===1?'disabled':''}>Previous</button><button data-log-page="${logPage+1}" ${logPage===pages?'disabled':''}>Next</button></div></div>`:'<p>No matching log entries.</p>')
}
function resourceContent(){
 if(!resourceData)return '<p>Loading resource usage…</p>'
 const r=resourceData
 const pct=r.memory_limit?Math.min(100,100*r.memory_bytes/r.memory_limit):null
 const uptime=Math.floor(r.uptime_seconds/60)
 return `<div class="resource-grid">
 ${metricCard('cpu','purple','CPU',r.cpu_percent==null?'Sampling…':r.cpu_percent.toFixed(1)+'%',r.cpu_cores+' available cores')}
 ${metricCard('memory','blue','Memory',r.memory_bytes==null?'Unavailable':formatBytes(r.memory_bytes),pct==null?'Working set':'of '+formatBytes(r.memory_limit))}
 ${metricCard('download','mint','Download',r.network_received_per_second==null?'Sampling…':formatBytes(r.network_received_per_second)+'/s')}
 ${metricCard('upload','gold','Upload',r.network_sent_per_second==null?'Sampling…':formatBytes(r.network_sent_per_second)+'/s')}</div>
 ${r.memory_raw_bytes==null?'':`<small>Container total ${formatBytes(r.memory_raw_bytes)} · File cache ${r.memory_file_cache_bytes==null?'unavailable':formatBytes(r.memory_file_cache_bytes)} · Process RSS ${r.process_memory_bytes==null?'unavailable':formatBytes(r.process_memory_bytes)}</small>`}
 <small>${esc(r.platform)} · ${esc(r.architecture)} · Python ${esc(r.python)} · Uptime ${Math.floor(uptime/60)}h ${uptime%60}m</small>
 ${appDetails?`<small>Data disk ${formatBytes(appDetails.disk.used)} used of ${formatBytes(appDetails.disk.total)}</small>`:''}`
}
async function loadResources(){
 if(!signedIn||page!==4||![5,6].includes(settingsTab))return
 try{
  const [details,resources]=await Promise.all([api('settings/details'),api('settings/resources')])
  appDetails=details;resourceData=resources
  if(!interactionHeld()&&page===4&&[5,6].includes(settingsTab)){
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
function recoveryCredentials(){
 return `<label>Current password<input name="password" type="password" autocomplete="current-password" required></label>
 ${authState?.mfa_enabled?'<label>Authenticator or recovery code<input name="code" autocomplete="one-time-code" required></label>':''}`
}
function criticalCredentials(){
 return settingsData?.critical_verification===false?'':recoveryCredentials()
}
function changeCriticalVerification(enabled){
 modal(enabled?'Enable critical-action verification':'Disable critical-action verification',
  `<p>${enabled?'Require password and configured MFA for backup and recovery actions.':'Disabling verification allows anyone with an active session to export credential keys and perform recovery actions.'}</p>
  <p>Confirm your identity to change this setting.</p>${recoveryCredentials()}`,async data=>{
   await api('settings/critical-verification','PUT',{...data,enabled})
   settingsData.critical_verification=enabled
   if(panel())panel().innerHTML=settingsContent()
   message('Critical-action verification '+(enabled?'enabled.':'disabled.'))
  },'Confirm change')
}
function recoveryExport(){
 modal('Download recovery archive',`<p>Export the database and its encryption key. Anyone with both files can access saved connection credentials.</p>${criticalCredentials()}`,async data=>{
  const finish=beginWait(450)
  try{
   const res=await fetch('/api/settings/recovery-export',{method:'POST',headers:{'Content-Type':'application/json','X-Cink-Request':'1'},body:JSON.stringify(data)})
   if(!res.ok)throw Error((await res.json().catch(()=>({}))).detail||'Export failed.')
   const url=URL.createObjectURL(await res.blob()),link=document.createElement('a')
   link.href=url;link.download='cink-recovery.zip';link.click()
   setTimeout(()=>URL.revokeObjectURL(url),60000)
   message('Recovery archive downloaded.')
  }finally{await finish()}
 },'Download archive')
}
function recoveryRestore(){
 modal('Restore database backup',`<p>Only use this on a fresh installation.</p>
 <div class="restore-account-warning" role="note"><b>Keep the backup account credentials ready</b><p>The username, password and MFA settings from the backup will replace your current account. You will be signed out and must use the backup account to sign in again.</p></div>
 <label>SQLite backup<input name="backup" type="file" accept=".sqlite3,.sqlite,.db" required></label>
 <label>Credential key<input name="key" type="password" autocomplete="off" required></label>
 ${criticalCredentials()}`,async(data,form)=>{
  const file=form.elements.backup.files[0]
  if(!file||file.size>64*1024*1024)throw Error('Select a SQLite backup up to 64 MiB.')
  if(!data.key||(settingsData?.critical_verification!==false&&!data.password))throw Error('Enter the credential key and any required verification.')
  if(!await confirmApp('Restore this backup?','Your current account will be replaced and you will be signed out. Make sure you know the backup account’s username, password and MFA method.'))throw Error('Restore cancelled.')
  const backup=await new Promise((resolve,reject)=>{
   const reader=new FileReader()
   reader.onload=()=>resolve(String(reader.result).split(',')[1])
   reader.onerror=()=>reject(Error('Could not read the backup.'))
   reader.readAsDataURL(file)
  })
  await api('settings/restore','POST',{backup,key:data.key,password:data.password,code:data.code||''})
  try{sessionStorage.setItem('cink-restore-signin','yes')}catch{}
  location.reload()
 },'Restore backup')
}
function backupAction(kind,value){
 const title=kind==='save'?'Confirm backup settings':kind==='run'?'Create recovery archive':'Download recovery archive'
 modal(title,`<p>${kind==='save'?'Save these backup settings':kind==='run'?'Create an archive containing the credential key':'Download a backup file'}.</p>${criticalCredentials()}`,async credentials=>{
  if(kind==='save'){
   await api('settings/backups','PUT',{...value,...credentials})
  }else if(kind==='run'){
   await api('settings/backups/run','POST',credentials)
  }else{
   const finish=beginWait(450)
   try{
   const url=kind==='database'?'/api/settings/backup':'/api/settings/backups/download?name='+encodeURIComponent(value)
   const response=await fetch(url,{
     method:'POST',headers:{'Content-Type':'application/json','X-Cink-Request':'1'},body:JSON.stringify(credentials)})
    if(!response.ok)throw Error((await response.json().catch(()=>({}))).detail||'Download failed.')
   const objectUrl=URL.createObjectURL(await response.blob()),link=document.createElement('a')
   link.href=objectUrl;link.download=kind==='database'?'cink-backup.sqlite3':value;link.click()
   setTimeout(()=>URL.revokeObjectURL(objectUrl),60000)
   }finally{await finish()}
  }
  message(kind==='save'?'Backup settings saved.':kind==='run'?'Recovery archive created.':'Recovery archive downloaded.')
  if(!['download','database'].includes(kind))await loadBackupSettings()
 },kind==='save'?'Save settings':kind==='run'?'Create backup':'Download')
}
document.addEventListener('click',async e=>{
 const platform=e.target.closest('[data-platform]')
 if(platform){
  const next=platform.dataset.platform
  if(next==='windows95'){
   if(localStorage.theme!=='windows95')localStorage.modernTheme=localStorage.theme||'dark'
   localStorage.theme='windows95'
  }else localStorage.theme=localStorage.modernTheme||'dark'
  document.documentElement.dataset.theme=localStorage.theme
  theme()
  if(panel())panel().innerHTML=settingsContent()
  return
 }
 const pageButton=e.target.closest('[data-log-page]')
 if(pageButton){
  logPage=Number(pageButton.dataset.logPage)
  $('#log-entries').innerHTML=logEntries()
  return
 }
 const b=e.target.closest('[data-setting],[data-palette],[data-test-notice],[data-log-refresh],[data-check-updates],[data-backup],[data-recovery-export],[data-recovery-restore],[data-backup-refresh],[data-backup-run],[data-stored-backup],[data-open-changelog],[data-retry-changelog],[data-account],[data-signout],[data-mfa-setup],[data-mfa-disable],[data-revoke-devices],#profile-button')
 if(!b)return
 e.stopPropagation()
 try{
 if(b.id==='profile-button'){setRoute(4,1);drawer(false);render();if(!settingsData)await loadSettings();return}
 if(b.hasAttribute('data-open-changelog')){await openChangelog();return}
 if(b.hasAttribute('data-retry-changelog')){await loadChangelog();return}
 if(b.hasAttribute('data-setting')){
 settingsSearch='';setRoute(4,+b.dataset.setting);render()
 if([3,6].includes(settingsTab))await loadLogs()
 if([5,6].includes(settingsTab))await loadResources()
 if([6,7].includes(settingsTab)&&!backupData)await loadBackupSettings()
 if(settingsTab===8){if(!changelogData)await loadChangelog();await acknowledgeChangelog()}
 }
 if(b.hasAttribute('data-backup-refresh'))await loadBackupSettings()
 if(b.hasAttribute('data-backup-run'))backupAction('run')
 if(b.dataset.storedBackup)backupAction('download',b.dataset.storedBackup)
 if(b.hasAttribute('data-account'))await changeAccount()
 if(b.hasAttribute('data-recovery-export'))recoveryExport()
 if(b.hasAttribute('data-recovery-restore'))recoveryRestore()
 if(b.hasAttribute('data-signout'))await signOut()
 if(b.hasAttribute('data-mfa-setup'))await setupMfa()
 if(b.hasAttribute('data-mfa-disable'))disableMfa()
 if(b.hasAttribute('data-revoke-devices')&&await confirmApp('Forget trusted devices?','All devices will require MFA at their next sign in.')){
 await api('auth/devices/revoke','POST');message('Trusted devices forgotten.')
 }
 if(b.dataset.palette){
  const [t,c]=b.dataset.palette.split(':')
  if(c==='custom'&&localStorage.getItem('custom-'+t)?.toLowerCase()==='#454545')localStorage.setItem('windows95-unlocked','yes')
  localStorage.setItem('palette-'+t,c);applyPalette();panel().innerHTML=settingsContent()
 }
 if(b.dataset.testNotice){await api('settings/notifications/'+b.dataset.testNotice+'/test','POST');message('Test notification sent')}
 if(b.hasAttribute('data-log-refresh'))await loadLogs()
 if(b.hasAttribute('data-check-updates')){
 const info=await api('settings/check-updates','POST').catch(err=>({error:err.message}))
 document.querySelector('#update-result').textContent=info.error||('Installed '+info.installed+' · Latest '+info.latest+(info.update_available?' · Update available':' · Up to date'))
 if(info.update_available)document.querySelector('#update-result').textContent+=' · Update the container with your Docker manager.'
 }
 if(b.hasAttribute('data-backup'))backupAction('database')
 }catch(err){message(err.message,'error')}
})
document.addEventListener('input',e=>{
 if(e.target.id==='settings-search'){
  settingsSearch=e.target.value
  if(settingsSearch.trim()&&settingsTab!==6&&settingsData){
   setRoute(4,6)
   panel().innerHTML=settingsContent()
   document.querySelectorAll('[data-setting]').forEach(b=>b.setAttribute('aria-selected',String(+b.dataset.setting===6)))
   loadLogs();loadResources()
  }
  filterSettings()
 }
 if(e.target.id==='log-search'){logFilter=e.target.value;logPage=1;$('#log-entries').innerHTML=logEntries()}
 if(e.target.dataset.customTheme){
  const t=e.target.dataset.customTheme
  localStorage.setItem('custom-'+t,e.target.value)
  localStorage.setItem('palette-'+t,'custom')
  applyPalette()
 }
})
document.addEventListener('change',async e=>{
 if(e.target.dataset.customTheme&&e.target.value.toLowerCase()==='#454545'){
  localStorage.setItem('windows95-unlocked','yes')
 }
 if(e.target.hasAttribute('data-critical-verification')){
  const enabled=e.target.checked
  e.target.checked=settingsData?.critical_verification!==false
  changeCriticalVerification(enabled)
 }
 if(e.target.id==='settings-section'){
  setRoute(4,Number(e.target.value));settingsSearch='';render()
  if([3,6].includes(settingsTab))loadLogs()
  if([5,6].includes(settingsTab))loadResources()
  if([7,6].includes(settingsTab))loadBackupSettings()
  if(settingsTab===8){if(!changelogData)await loadChangelog();await acknowledgeChangelog()}
 }
 if(e.target.id==='log-page-size'){
  logPageSize=Number(e.target.value);logPage=1
  $('#log-entries').innerHTML=logEntries()
 }
 if(e.target.name==='frequency'&&e.target.closest('#backup-settings-form')){
  const f=e.target.closest('form')
  f.querySelector('[data-backup-weekday]').hidden=e.target.value!=='weekly'
  f.querySelector('[data-backup-monthday]').hidden=e.target.value!=='monthly'
 }
 if(e.target.id==='log-type'){logType=e.target.value;logPage=1;$('#log-entries').innerHTML=logEntries()}
 if(e.target.dataset.customTheme&&panel())panel().innerHTML=settingsContent()
})
setInterval(loadResources,3000)
setInterval(()=>{
 if(signedIn&&page===4&&[3,6].includes(settingsTab)&&!document.hidden)loadLogs().catch(()=>{})
},5000)
document.addEventListener('submit',async e=>{
 const f=e.target
 if(f.id==='backup-settings-form'){
  e.preventDefault()
  const data=Object.fromEntries(new FormData(f))
  data.enabled=f.elements.enabled.checked
  for(const k of ['weekday','month_day','retention'])data[k]=Number(data[k])
  if(!data.time||data.retention<1||data.retention>365||data.month_day<1||data.month_day>28){
   message('Check the backup time, day and retention values.','error');return
  }
  backupAction('save',data);return
 }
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
 setRoute(2)
 render()
 directoryForm()
 }
})

