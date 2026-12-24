const $=s=>document.querySelector(s)
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>`&#${c.charCodeAt(0)};`)
const paths={
 Dashboard:'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z',
 Cink:'M21 10a9 9 0 0 0-16-4L3 9m0-6v6h6M3 14a9 9 0 0 0 16 4l2-3m0 6v-6h-6',
 'Cink Directories':'M3 5h7l2 3h9v12H3zM3 11h18',
 'Cink Source':'M6 18a5 5 0 0 1 0-10 7 7 0 0 1 13 2 4 4 0 0 1 0 8H6',
 Settings:'M3 6h6m4 0h8M3 18h10m4 0h4M9 4h4v4H9zM13 16h4v4h-4z',
 sun:'M17 12a5 5 0 1 1-10 0 5 5 0 1 1 10 0M12 1v2m0 18v2M1 12h2m18 0h2M4 4l2 2m12 12 2 2M4 20l2-2M18 6l2-2',
 moon:'M21 14A10 10 0 0 1 10 3a9.5 9.5 0 1 0 11 11',
 plus:'M5 12h14M12 5v14',close:'M5 5l14 14M5 19 19 5',menu:'M3 6h18M3 12h18M3 18h18',
 success:'M21 12a9 9 0 1 1-9-9 9 9 0 0 1 9 9M8 12l3 3 5-6',
 error:'M21 12a9 9 0 1 1-9-9 9 9 0 0 1 9 9M12 7v6m0 3v.1',
 clock:'M21 12a9 9 0 1 1-9-9 9 9 0 0 1 9 9M12 6v6l4 2',
 activity:'M2 12h5l3-8 4 16 3-8h5',arrow:'M5 12h14m-6-6 6 6-6 6'
}
const pages=Object.keys(paths).slice(0,5)
const pageLabels=['Dashboard','Sync operations','Directories','Sync sources','Settings']
paths.fileManager='M3 6h7l2 3h9v11H3zM7 14h10'
pages.push('fileManager')
pageLabels.push('File manager')
const icon=k=>`<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round" stroke-linecap="round"><path d="${paths[k]}"/></svg>`
const tile=(k,c='mint')=>`<span class="tint" style="color:var(--${c})">${icon(k)}</span>`
const empty=(k,t,d='')=>`<div class="empty">${tile(k)}<b>${t}</b>${d}</div>`
const btn=(label,action,cls='',symbol='')=>`<button type="button" class="${cls}" data-do="${esc(action)}">${symbol?icon(symbol):''}${esc(label)}</button>`
let traffic=[],sampleTime=0
let signedIn=false
let legacyThemeUser=null
let liveProgress={},progressDialog=null
let dashboardShowManual=false
let clockHours='24',clockDate='short'
Object.assign(paths,{
 file:'M6 3h8l4 4v14H6zM14 3v5h4',
 cpu:'M6 6h12v12H6zM9 9h6v6H9zM9 2v4m6-4v4M9 18v4m6-4v4M2 9h4m-4 6h4m12-6h4m-4 6h4',
 memory:'M3 7h18v9H3zM6 10h3v3H6zM12 10h3v3h-3zM6 16v3m4-3v3m4-3v3m4-3v3',
 download:'M12 3v12m-5-5 5 5 5-5M4 17v4h16v-4',
 upload:'M12 16V4m-5 5 5-5 5 5M4 17v4h16v-4',
 mode:'M4 7h13l-3-3m3 3-3 3M20 17H7l3-3m-3 3 3 3',
 eye:'M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12zM15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0',
 eyeOff:'M3 3l18 18M10 5c7-1 12 7 12 7s-2 4-6 6M6 7c-3 2-4 5-4 5s4 7 10 7c1 0 2 0 3-1',
 folder:'M3 6h7l2 3h9v11H3z',
 sftp:'M12 3l8 3v6c0 5-4 8-8 10-4-2-8-5-8-10V6zM9 12l2 2 4-5',
 ftp:'M3 7h18M3 17h18M6 4L3 7l3 3m12 4 3 3-3 3',
 ftps:'M4 7h11m-8-3L4 7l3 3m5 5h8v6h-8zM14 15v-3a2 2 0 0 1 4 0v3',
 webdav:'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0M3 12h18M12 3c5 5 5 13 0 18-5-5-5-13 0-18z',
 smb:'M3 4h18v13H3zM8 21h8m-4-4v4',
 logout:'M10 4H4v16h6m5-12 4 4-4 4m-7-4h11',
 play:'M7 4l14 8-14 8z',analyze:'M4 19h16M6 15V9m6 6V4m6 11V7',
 edit:'M4 20l4-1L20 7l-3-3L5 16z',copy:'M8 8h12v12H8zM4 16V4h12',
 trash:'M4 7h16M9 7V4h6v3M7 7l1 13h8l1-13',
 reset:'M4 11a8 8 0 1 1 2 7M4 4v7h7',pause:'M8 5v14m8-14v14',
 info:'M12 11v6m0-10v1M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0',
 stop:'M6 6h12v12H6z',
 skipped:'M4 5l8 7-8 7zM15 5v14',
 scheduleOn:'M4 6h16v14H4zM4 10h16M8 3v6m8-6v6M9 15l2 2 4-4',
 scheduleOff:'M4 6h16v14H4zM4 10h16M8 3v6m8-6v6M9 15h6'
})
const routePages=['dashboard','sync','directories','sources','settings','files','users']
pageLabels.push('User management')
const routeSections=['general','profile','notifications','logs','theme','app-details','all','backups','changelog']
function readRoute(){
 const [name,section]=location.hash.slice(1).split('/')
 const pageIndex=routePages.indexOf(name)
 return {page:pageIndex<0?0:pageIndex,section:routeSections.indexOf(section)}
}
function setRoute(index,section=null){
 if(index===4&&authState?.role&&authState.role!=='admin'&&![1,4].includes(section))section=1
 page=index
 window.dispatchEvent(new Event('cink-legacy-route'))
 if(index===4&&section!==null)settingsTab=section
 const hash='#'+routePages[index]+(index===4?'/'+routeSections[settingsTab]:'')
 if(location.hash!==hash)history.pushState(null,'',hash)
}
function restoreRoute(){
 const route=readRoute()
 page=route.page
 window.dispatchEvent(new Event('cink-legacy-route'))
 if(page===4)settingsTab=route.section<0?6:route.section
 if(signedIn)guardUserRoute()
 drawer(false);render()
 if(page===0)refreshDashboard()
 if(page===4&&signedIn){
  if([3,6].includes(settingsTab))loadLogs()
  if([5,6].includes(settingsTab))loadResources()
  if([7,6].includes(settingsTab))loadBackupSettings()
 }
}
window.addEventListener('popstate',restoreRoute)
window.addEventListener('hashchange',restoreRoute)
let page=readRoute().page,week=false,jobs=[],sources=[],mounts=[],runs=[],active=[],zone='UTC',ready=false,timer,revision=0
let dashboardData=null,dashboardRevision=0
let seenRunStates=null
function observeRuns(list){
 if(seenRunStates){
  for(const r of [...list].reverse()){
   if(r.status==='running'||seenRunStates.get(r.id)===r.status)continue
   const name=jobName(r)
   const outcomes={success:['completed successfully.','success'],analyzed:['analysis completed.','success'],
    error:['failed. Open run details for more information.','error'],cancelled:['was cancelled.','warning'],
    interrupted:['was interrupted. Check run details.','warning']}
   const result=outcomes[r.status]
   if(result)message(name+' · '+result[0],result[1])
  }
 }
 seenRunStates=new Map(list.map(r=>[r.id,r.status]))
}
// Keep controls mounted until the pointer interaction and its click have finished.
const heldPointers=new Set()
window.addEventListener('pointerdown',e=>heldPointers.add(e.pointerId),true)
for(const type of ['pointerup','pointercancel']){
 window.addEventListener(type,e=>setTimeout(()=>heldPointers.delete(e.pointerId),0),true)
}
window.addEventListener('blur',()=>heldPointers.clear())
const interactionHeld=()=>heldPointers.size>0
async function refreshDashboard(){
 if(!signedIn)return
 const seq=++dashboardRevision,period=week?'week':'today'
 const data=await api('dashboard?period='+period)
 if(seq!==dashboardRevision||period!==(week?'week':'today'))return
 dashboardData=data
 if(page===0&&!$('dialog[open]')&&!interactionHeld())render()
}
paths.bell='M18 8a6 6 0 0 0-12 0c0 7-3 8-3 10h18c0-2-3-3-3-10M9 21a3 3 0 0 0 6 0'
paths.warning='M12 3 2 21h20L12 3zM12 9v5m0 3v.1'
const noticeKey='cink-toast-history-v1'
let noticeHistory=[]
try{const saved=JSON.parse(localStorage.getItem(noticeKey)||'[]');if(Array.isArray(saved))noticeHistory=saved.filter(n=>typeof n.text==='string'&&Number.isFinite(n.time)).slice(0,200)}catch{}
function saveNotices(){try{localStorage.setItem(noticeKey,JSON.stringify(noticeHistory))}catch{};updateNoticeButton();refreshNoticeMenu?.()}
function updateNoticeButton(){
 const b=$('#notification-button');if(!b)return
 const unread=noticeHistory.filter(n=>!n.read).length
 b.innerHTML=icon('bell')+(unread?`<span class="notice-count">${unread>99?'99+':unread}</span>`:'')
 b.setAttribute('aria-label',`Notification history, ${unread} unread`)
}
let noticeMenu=null,refreshNoticeMenu=null
function closeNotices(){
 if(!noticeMenu)return
 noticeHistory.forEach(n=>n.read=true);saveNotices()
 noticeMenu.remove();noticeMenu=null;refreshNoticeMenu=null
 $('#notification-button').setAttribute('aria-expanded','false')
}
function focusNotificationTrigger(){
 const button=$('#notification-button')
 ;(button.closest('.legacy-header-tools')?.querySelector('.legacy-tools-trigger')||button).focus()
}
function showNotices(){
 if(noticeMenu){closeNotices();return}
 const d=document.createElement('section');d.id='notification-menu';d.className='notice-menu';d.setAttribute('aria-label','Notification history')
 noticeMenu=d
 d.innerHTML='<header><div><h2>Notifications</h2><small>Recent messages from Cink</small></div><button type="button" class="notice-close" aria-label="Close notifications">'+icon('close')+'</button></header><div class="notice-tools"><button type="button" class="notice-read">Mark all read</button><button type="button" class="notice-clear">Clear history</button></div><div class="notice-list"></div>'
 function renderNotices(){
  const list=d.querySelector('.notice-list');list.replaceChildren()
  if(!noticeHistory.length){const p=document.createElement('p');p.textContent='No notifications yet.';list.append(p)}
  for(const n of noticeHistory){
   const kind=['success','warning','error'].includes(n.type)?n.type:'info'
   const item=document.createElement('article');item.className='notice-entry '+kind
   const symbol=document.createElement('span');symbol.className='notice-kind-icon'
   symbol.innerHTML=icon(kind==='warning'?'warning':kind==='error'?'error':kind==='success'?'success':'info')
   const content=document.createElement('div');content.className='notice-content'
   const head=document.createElement('div');head.className='notice-heading'
   const label=document.createElement('b');label.textContent={success:'Success',error:'Failed',warning:'Warning',info:'Information'}[kind]
   const time=document.createElement('time');time.dateTime=new Date(n.time).toISOString()
   const minutes=Math.max(0,Math.floor((Date.now()-n.time)/60000))
   time.textContent=minutes<1?'Now':minutes<60?minutes+'m ago':minutes<1440?Math.floor(minutes/60)+'h ago':formatAppDay(new Date(n.time))
   time.title=formatAppDate(new Date(n.time))
   head.append(label,time)
   const title=document.createElement('p');title.textContent=n.text
   content.append(head,title)
   const dismiss=document.createElement('button');dismiss.type='button';dismiss.className='notice-dismiss'
   dismiss.setAttribute('aria-label','Dismiss '+label.textContent+' notification');dismiss.innerHTML=icon('close')
   dismiss.onclick=()=>{noticeHistory=noticeHistory.filter(x=>x!==n);saveNotices();d.querySelector('.notice-close').focus()}
   item.append(symbol,content,dismiss);list.append(item)
  }
  d.querySelector('.notice-read').disabled=!noticeHistory.some(n=>!n.read)
  d.querySelector('.notice-clear').disabled=!noticeHistory.length
 }
 d.querySelector('.notice-close').onclick=()=>{closeNotices();focusNotificationTrigger()}
 d.querySelector('.notice-read').onclick=()=>{noticeHistory.forEach(n=>n.read=true);saveNotices();renderNotices()}
 d.querySelector('.notice-clear').onclick=()=>{noticeHistory=[];saveNotices();renderNotices()}
 refreshNoticeMenu=renderNotices
 document.body.append(d);renderNotices()
 const button=$('#notification-button'),rect=(button.closest('.legacy-header-tools')?.querySelector('.legacy-tools-trigger')||button).getBoundingClientRect()
 const width=d.getBoundingClientRect().width
 d.style.left=Math.max(12,Math.min(window.innerWidth-width-12,rect.right-width))+'px'
 d.style.top=Math.max(12,Math.min(rect.bottom+10,window.innerHeight-120))+'px'
 d.style.maxHeight=Math.max(100,window.innerHeight-parseFloat(d.style.top)-12)+'px'
 button.setAttribute('aria-expanded','true');d.querySelector('.notice-close').focus()
}
document.addEventListener('pointerdown',e=>{if(noticeMenu&&!noticeMenu.contains(e.target)&&!$('#notification-button').contains(e.target))closeNotices()})
document.addEventListener('keydown',e=>{if(noticeMenu&&e.key==='Escape'){closeNotices();focusNotificationTrigger();e.preventDefault()}})
window.addEventListener('resize',closeNotices)
$('#notification-button').onclick=showNotices
updateNoticeButton()
window.addEventListener('storage',e=>{if(e.key===noticeKey){try{noticeHistory=JSON.parse(e.newValue||'[]');updateNoticeButton();refreshNoticeMenu?.()}catch{}}})
function message(t,type='success'){
 if(!t)return
 if(signedIn){noticeHistory.unshift({text:String(t).slice(0,2000),type,time:Date.now(),read:false});noticeHistory=noticeHistory.slice(0,200);saveNotices()}
 const dialog=[...document.querySelectorAll('dialog[open]')].at(-1)
 const host=dialog||$('#toast')
 const el=document.createElement('div')
 el.className='toast-item '+type
 el.setAttribute('role',type==='error'?'alert':'status')
 const text=document.createElement('span');text.textContent=t
 const close=document.createElement('button');close.type='button';close.ariaLabel='Dismiss message';close.innerHTML=icon('close')
 close.onclick=()=>el.remove()
 const symbol=document.createElement('span')
 symbol.className='toast-symbol'
 symbol.innerHTML=icon(type==='error'?'error':type==='warning'?'info':'success')
 el.append(symbol,text,close)
 host.append(el)
 setTimeout(()=>{el.classList.add('leaving');setTimeout(()=>el.remove(),220)},6500)
}
let validationId=0
function wirePasswordStrength(form){
 const field=form.elements.password,box=form.querySelector('.password-strength')
 if(!field||!box)return
 const update=()=>{
  const v=field.value
  const score=Number(v.length>=8)+Number(v.length>=12)+Number(/[a-z]/.test(v)&&/[A-Z]/.test(v))+Number(/\d/.test(v)&&/[^a-zA-Z0-9]/.test(v))
  const track=box.querySelector('.strength-track span')
  track.style.width=score*25+'%';track.style.background=score>=3?'var(--mint)':score>=2?'var(--gold)':'var(--red)'
  box.querySelector('small').textContent='Password strength · '+(!v?'Enter a password':score>=3?'Good':score>=2?'Fair':'Weak')
 }
 field.addEventListener('input',update);update()
}
function clearFieldError(input){
 const id=input.dataset.errorId
 if(!id)return
 document.getElementById(id)?.remove()
 const descriptions=(input.getAttribute('aria-describedby')||'').split(' ').filter(v=>v&&v!==id)
 if(descriptions.length)input.setAttribute('aria-describedby',descriptions.join(' '))
 else input.removeAttribute('aria-describedby')
 input.removeAttribute('aria-invalid');delete input.dataset.errorId
}
function validateForm(form){
 let first=null
 for(const input of form.elements){
  if(!input.willValidate)continue
  clearFieldError(input)
  if(input.validity.valid)continue
  const v=input.validity
  const msg=v.valueMissing?'This field is required.':v.patternMismatch&&input.name==='username'?'Use 3–64 letters, numbers, dots, underscores or hyphens for the username.':v.tooShort?'Enter at least '+input.minLength+' characters.':
   v.rangeUnderflow||v.rangeOverflow?'Enter a value between '+input.min+' and '+input.max+'.':
   v.patternMismatch?'Enter a value in the requested format.':v.typeMismatch?'Enter a valid '+(input.type==='email'?'email address':'value')+'.':'Check this value.'
  const error=document.createElement('small')
  error.className='field-error';error.id='field-error-'+(++validationId);error.textContent=msg
  const anchor=input.closest('.password-wrap')||input
  anchor.after(error);input.dataset.errorId=error.id
  input.setAttribute('aria-invalid','true')
  input.setAttribute('aria-describedby',((input.getAttribute('aria-describedby')||'')+' '+error.id).trim())
  first??=input
 }
 if(first){first.focus();first.scrollIntoView({block:'nearest'});return false}
 return true
}
document.addEventListener('submit',e=>{
 if(e.target instanceof HTMLFormElement&&!validateForm(e.target)){e.preventDefault();e.stopImmediatePropagation()}
},true)
document.addEventListener('input',e=>{if(e.target.dataset?.errorId)clearFieldError(e.target)})
document.addEventListener('change',e=>{if(e.target.dataset?.errorId)clearFieldError(e.target)})
function prepareForms(root){
 if(root instanceof HTMLFormElement)root.noValidate=true
 root.querySelectorAll?.('form').forEach(f=>f.noValidate=true)
}
new MutationObserver(records=>{
 for(const record of records)for(const node of record.addedNodes)if(node.nodeType===1)prepareForms(node)
}).observe(document.body,{childList:true,subtree:true})
prepareForms(document)
let waitingDialog=null
function beginWait(minDuration=0){
 if(waitingDialog)throw Error('Please wait for the current operation to finish.')
 const started=performance.now()
 const d=document.createElement('dialog')
 d.className='wait-dialog'
 d.setAttribute('aria-label','Operation in progress')
 d.innerHTML='<div class="wait-content"><span class="wait-spinner" aria-hidden="true"></span><div role="status"><b>Working…</b><small>Please wait while Cink completes this operation.</small></div></div>'
 d.addEventListener('cancel',e=>e.preventDefault())
 document.body.append(d);d.showModal();waitingDialog=d
 return async ()=>{
  const remaining=minDuration-(performance.now()-started)
  if(remaining>0)await new Promise(resolve=>setTimeout(resolve,remaining))
  d.close();d.remove();if(waitingDialog===d)waitingDialog=null
 }
}
async function api(route,method='GET',body){
 const blocking=/^connections\/(?:test|browse|[^/?]+\/(?:test|preview|files))\b/.test(route)
  || /^settings\/(?:check-updates|notifications\/[^/]+\/test)\b/.test(route)
  || (['POST','PUT','DELETE'].includes(method)&&!/^auth\//.test(route))
 const finish=blocking?beginWait(450):null
 try{
 const res=await fetch('/api/'+route,{method,headers:{'Content-Type':'application/json','X-Cink-Request':'1'},body:JSON.stringify(body)})
 if(res.status===401&&!route.startsWith('auth/')&&signedIn)lockSession()
 if(!res.ok)throw Error((await res.json().catch(()=>({}))).detail||res.statusText)
 return await res.json()
 }finally{if(finish)await finish()}
}
async function refresh(){
 if(!signedIn)return
 if(legacyThemeUser!==authState?.username)await loadUserTheme()
 const seq=++revision
 try{
  const data=await Promise.all(['jobs','connections','mounts','runs','status','directories','settings'].map(r=>api(r)))
  if(seq!==revision)return
  const changed=true
  ;[jobs,sources,mounts,runs]=data
  observeRuns(runs)
  dirs=data[5].map(d=>({id:d.id,name:d.name,mount:d.mount,remote:d.connection_id,path:d.path,can_manage_access:d.can_manage_access}))
  migrateDirectories()
  traffic=data[4].traffic||[]
  sampleTime=data[4].sample_time||0
  active=data[4].active
  liveProgress=data[4].progress||{}
  zone=data[4].timezone
  dashboardShowManual=!!data[6].dashboard_show_manual
  clockHours=data[6].clock_hours||'24';clockDate=data[6].clock_date||'short'
  $('#side-version').textContent=data[6].version?'Cink v'+data[6].version:''
  updateClock()
  $('#zone').textContent=zone
  $('#health').textContent='Server online'
  $('#health').style.color='var(--mint)'
  const firstLoad=!ready
  ready=true
  if(page===0)await refreshDashboard()
  if(!interactionHeld()&&(firstLoad||page===0||(changed&&![4,5].includes(page))))render()
 }catch(e){
  $('#health').textContent='Offline'
  $('#health').style.color='var(--red)'
  if(!ready)$('#view').innerHTML=empty('error','Could not load workspace','Reconnecting…')
 }
}
function theme(){
 const dark=document.documentElement.dataset.theme!=='light'
 const label=dark?'Light mode':'Dark mode'
 $('#theme').innerHTML=icon(dark?'sun':'moon')+`<span>${label}</span>`
 $('#theme').ariaLabel='Switch to '+label
 $('#theme').title='Switch to '+label
}
async function loadUserTheme(){
 const username=authState?.username
 if(!username)return
 try{
  const value=await api('settings/theme')
  if(!signedIn||authState?.username!==username)return
  localStorage.setItem('theme',value.theme)
  for(const mode of ['dark','light']){
   localStorage.setItem('palette-'+mode,value[mode+'_palette'])
   const custom=value[mode+'_custom']
   if(custom)localStorage.setItem('custom-'+mode,custom);else localStorage.removeItem('custom-'+mode)
  }
  if(value.windows95_unlocked)localStorage.setItem('windows95-unlocked','yes');else localStorage.removeItem('windows95-unlocked')
  localStorage.removeItem('modernTheme')
  document.documentElement.dataset.theme=value.theme
  applyPalette();theme();legacyThemeUser=username
 }catch{/* Retry on the next refresh. */}
}
let pendingUserTheme, savingUserTheme=false
async function saveUserTheme(){
 if(!signedIn||legacyThemeUser!==authState?.username)return
 pendingUserTheme={username:legacyThemeUser,value:{theme:localStorage.getItem('theme')||'dark',
  dark_palette:localStorage.getItem('palette-dark')||'mint',light_palette:localStorage.getItem('palette-light')||'mint',
  dark_custom:localStorage.getItem('custom-dark'),light_custom:localStorage.getItem('custom-light'),
  windows95_unlocked:localStorage.getItem('windows95-unlocked')==='yes'}}
 if(savingUserTheme)return
 savingUserTheme=true
 try{
  while(pendingUserTheme){
   const next=pendingUserTheme;pendingUserTheme=null
   if(signedIn&&next.username===authState?.username)await api('settings/theme','PUT',next.value)
  }
 }catch(e){message(e.message,'error')}
 finally{savingUserTheme=false}
}
$('#theme').onclick=()=>{
 localStorage.theme=document.documentElement.dataset.theme=localStorage.theme==='light'?'dark':'light'
 theme()
 void saveUserTheme()
}
theme()
function drawer(open){
 if(!matchMedia('(max-width:870px)').matches){
  $('#shade').hidden=true
  $('main').inert=false
  $('#side').classList.remove('open')
  return
 }
 $('#side').classList.toggle('open',open)
 $('#shade').hidden=!open
 $('main').inert=open
 $('#menu').setAttribute('aria-expanded',open)
 $(open?'#closeMenu':'#menu').focus()
}
$('#menu').innerHTML=icon('menu')
function applyNav(){
 const collapsed=localStorage.getItem('nav-collapsed')==='true'
 document.body.classList.toggle('nav-collapsed',collapsed)
 $('#menu').setAttribute('aria-expanded',String(!collapsed))
}
applyNav()
$('#menu').onclick=()=>{
 if(matchMedia('(max-width:870px)').matches)drawer(true)
 else{
  localStorage.setItem('nav-collapsed',String(!document.body.classList.contains('nav-collapsed')))
  applyNav()
 }
}
$('#shade').onclick=$('#closeMenu').onclick=()=>drawer(false)
document.onkeydown=e=>{if(e.key==='Escape'&&!$('#shade').hidden)drawer(false)}
matchMedia('(max-width:870px)').onchange=()=>drawer(false)
$('nav').innerHTML=[0,1,2,3,5,4].map(i=>`<button data-do="page ${i}" title="${esc(pageLabels[i])}" aria-label="${esc(pageLabels[i])}">${icon(pages[i])}<span class="nav-label">${esc(pageLabels[i])}</span></button>`).join('')
$('#logout-button').innerHTML=icon('logout')+'<span>Sign out</span>'
$('#logout-button').onclick=()=>signOut()
function formatAppDate(date){
 const hourCycle=clockHours==='12'?'h12':'h23'
 if(['iso','dmy','mdy','dmy-dash','day-month','month-day'].includes(clockDate)){
  const p=Object.fromEntries(new Intl.DateTimeFormat('en-GB',{timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(date).map(x=>[x.type,x.value]))
  const month=new Intl.DateTimeFormat('en',{timeZone:zone,month:'short'}).format(date)
  const day={iso:`${p.year}-${p.month}-${p.day}`,dmy:`${p.day}/${p.month}/${p.year}`,
   mdy:`${p.month}/${p.day}/${p.year}`,'dmy-dash':`${p.day}-${p.month}-${p.year}`,
   'day-month':`${p.day} ${month} ${p.year}`,'month-day':`${month} ${p.day}, ${p.year}`}[clockDate]
  const time=new Intl.DateTimeFormat(undefined,{timeZone:zone,hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle}).format(date)
  return day+' '+time
 }
 return new Intl.DateTimeFormat(undefined,{timeZone:zone,weekday:clockDate==='long'?'long':'short',day:'numeric',month:clockDate==='long'?'long':'short',year:'numeric',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle}).format(date)
}
function formatAppDay(date){
 const full=formatAppDate(date)
 const time=new Intl.DateTimeFormat(undefined,{timeZone:zone,hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:clockHours==='12'?'h12':'h23'}).format(date)
 return full.replace(time,'').replace(/[,\s]+$/,'')
}
function updateClock(){
 const el=$('#app-clock')
 try{
  const now=new Date()
  el.dateTime=now.toISOString()
  el.textContent=formatAppDate(now)
  el.title=zone
 }catch{}
}
updateClock()
setInterval(updateClock,1000)
function render(){
 const focus=document.activeElement?.dataset.do
 document.title=pageLabels[page]+' · Cink'
 $('h1').textContent=pageLabels[page]
 document.querySelectorAll('nav button').forEach(b=>b.dataset.do===`page ${page}`?b.setAttribute('aria-current','page'):b.removeAttribute('aria-current'))
 $('#action').innerHTML=ready?(['',btn('New sync job','job','primary','plus'),btn('Add directory','directory','primary','plus'),btn('Add source','source','primary','plus'),''][page]||''):''
 if(!ready)return
 $('#view').innerHTML=`<div class="stack ${page===0?'dashboard-cards':''}">${[dashboard,jobPage,directoryPage,sourcePage,settingsPage,fileManagerPage,usersPage][page]()}</div>`
 if(page===5)mountFileManager()
 if(focus&&!$('dialog'))document.querySelector(`[data-do="${CSS.escape(focus)}"]`)?.focus({preventScroll:true})
}
const labels={success:'Succeeded',error:'Failed',analyzed:'Analyzed',cancelled:'Cancelled',interrupted:'Interrupted',running:'In progress'}
const colors={success:'mint',error:'red',analyzed:'purple',cancelled:'gold',interrupted:'blue',running:'purple'}
const statuses=Object.keys(labels).filter(s=>s!=='running')
const counts=()=>Object.fromEntries(statuses.map(s=>[s,0]))
const jobName=r=>jobs.find(j=>j.id===r.job_id)?.name||'Deleted sync job'
const stamp=t=>t==null?'Unavailable':formatAppDate(new Date(t*1000))
const scheduled=j=>j.cron||j.interval>0
function smoothPath(points){
 if(!points.length)return ''
 return 'M'+points[0].join(' ')+points.slice(1).map(([x,y],i)=>{
  const [px,py]=points[i],mid=(px+x)/2
  return ` C${mid} ${py} ${mid} ${y} ${x} ${y}`
 }).join('')
}
function speedSeries(samples){
 return samples.map((_,i)=>samples.slice(Math.max(0,i-4),i+1).reduce((a,b)=>a+b,0)/5)
}
function activityChart(buckets,max){
 const series=statuses.map(k=>{
  const pts=buckets.map((b,i)=>[4+i*92/Math.max(1,buckets.length-1),94-86*b[k]/max])
  return {k,pts,path:smoothPath(pts)}
 })
 return `<div class="activity-chart">
 <svg viewBox="0 0 100 100" preserveAspectRatio="none" role="img" aria-label="Sync outcomes by time period">
 <defs>${series.map(({k})=>`<linearGradient id="activity-${k}" x1="0" y1="0" x2="0" y2="1"><stop stop-color="var(--chart-${colors[k]})" stop-opacity=".32"/><stop offset="1" stop-color="var(--chart-${colors[k]})" stop-opacity=".02"/></linearGradient>`).join('')}</defs>
 ${[8,29.5,51,72.5,94].map(y=>`<path d="M0 ${y}H100" stroke="var(--edge)" stroke-dasharray="2 3" vector-effect="non-scaling-stroke"/>`).join('')}
 ${series.filter(({k})=>buckets.some(b=>b[k])).map(({k,path,pts})=>`
 <path d="${path} L96 94 L4 94 Z" fill="url(#activity-${k})"/>
 <path d="${path}" stroke="var(--chart-${colors[k]})" stroke-width="2.5" fill="none" vector-effect="non-scaling-stroke"/>
 ${pts.map(([x,y])=>`<circle cx="${x}" cy="${y}" r="1.15" fill="var(--chart-${colors[k]})"/>`).join('')}`).join('')}
 ${buckets.map((b,i)=>{
  const width=100/buckets.length
  const tip=b.label+'\n'+statuses.map(k=>labels[k]+' · '+b[k]).join('\n')
  return `<rect x="${i*width}" y="0" width="${width}" height="100" fill="transparent" tabindex="0" data-chart-tip="${esc(tip)}"/>`
 }).join('')}
 </svg>
 <div class="chart-labels">${buckets.map(b=>`<small title="${statuses.map(k=>labels[k]+' '+b[k]).join(', ')}">${b.label}</small>`).join('')}</div></div>`
}
function outcomeChart(totals,n){
 const circumference=2*Math.PI*42
 let offset=0
 const segments=statuses.filter(k=>totals[k]>0).map(k=>{
  const length=totals[k]/n*circumference,start=offset
  offset+=length
  const gap=n===totals[k]?0:Math.min(4,length*.35)
  return `<circle cx="50" cy="50" r="42" fill="none" stroke="url(#outcome-${k})" stroke-width="9" stroke-linecap="round" stroke-dasharray="${length-gap} ${circumference-length+gap}" stroke-dashoffset="${-start}" tabindex="0" data-chart-tip="${esc(labels[k]+' · '+totals[k]+' runs')}"/>`
 }).join('')
 return `<div class="outcome-chart"><svg viewBox="0 0 100 100" role="img" aria-label="Run outcomes, ${n} finished runs">
 <defs>${statuses.map(k=>`<linearGradient id="outcome-${k}" x1="0" y1="0" x2="1" y2="1"><stop stop-color="var(--chart-${colors[k]})"/><stop offset="1" stop-color="color-mix(in srgb,var(--chart-${colors[k]}),white 25%)"/></linearGradient>`).join('')}</defs>
 <circle cx="50" cy="50" r="42" fill="none" stroke="var(--hover)" stroke-width="9"/>
 <g transform="rotate(-90 50 50)">${segments}</g></svg>
 <div><strong>${n}</strong><small>Finished runs</small></div></div>`
}
function schedule(j){
 if(!j.cron){
  if(!j.interval)return 'Manual only'
  const [n,unit]=j.interval%3600===0?[j.interval/3600,'hour']:j.interval%60===0?[j.interval/60,'minute']:[j.interval,'second']
  return `Every ${n} ${unit}${n===1?'':'s'}`
 }
 const [minute,hour,day,month,weekday]=j.cron.trim().split(/\s+/)
 if(month!=='*'||!weekday)return 'Advanced schedule'
 const days={mon:'Monday',tue:'Tuesday',wed:'Wednesday',thu:'Thursday',fri:'Friday',sat:'Saturday',sun:'Sunday'}
 const dayName=d=>days[d.toLowerCase()]||['Monday','Tuesday','Wednesday','Thursday','Friday','Saturday','Sunday'][Number(d)]||d
 const dayText=weekday==='*'?'every day':weekday.split(',').map(d=>d.includes('-')?d.split('-').map(dayName).join(' through '):dayName(d)).join(', ')
 const clock=/^\d+$/.test(hour)&&/^\d+$/.test(minute)?`${hour.padStart(2,'0')}:${minute.padStart(2,'0')}`:null
 if(day!=='*'&&/^\d+$/.test(day)&&clock&&weekday==='*')return `Day ${day} of each month at ${clock}`
 if(day!=='*')return 'Advanced schedule'
 if(clock)return `${dayText==='every day'?'Every day':dayText} at ${clock}`
 const hourlyRange=/^(\d+)-23\/(\d+)$/.exec(hour)
 if(hourlyRange&&/^\d+$/.test(minute)){
  const start=Number(hourlyRange[1]),step=Number(hourlyRange[2])
  if(start<23&&step>=1&&step<24){
   const last=start+Math.floor((23-start)/step)*step,mm=minute.padStart(2,'0')
   return `Every ${step} hour${step===1?'':'s'} from ${String(start).padStart(2,'0')}:${mm} to ${String(last).padStart(2,'0')}:${mm}`+(weekday==='*'?'':` · ${dayText}`)
  }
 }
 if(hour==='*'&&/^\d+$/.test(minute))return `Every hour at minute ${minute.padStart(2,'0')}`+(weekday==='*'?'':` · ${dayText}`)
 if(minute==='*'&&hour==='*')return 'Every minute'+(weekday==='*'?'':` · ${dayText}`)
 if(/^\*\/\d+$/.test(minute)&&hour==='*'){
  const step=Number(minute.slice(2))
  if(step<1||step>59)return 'Advanced schedule'
  const values=Array.from({length:Math.ceil(60/step)},(_,i)=>String(i*step).padStart(2,'0'))
  return (60%step===0?`Every ${step} minute${step===1?'':'s'}`:`At minutes ${values.join(' and ')} each hour`)+(weekday==='*'?'':` · ${dayText}`)
 }
 if(/^\*\/\d+$/.test(hour)&&/^\d+$/.test(minute)){
  const step=Number(hour.slice(2))
  if(step>0&&24%step===0)return `Every ${step} hour${step===1?'':'s'} at :${minute.padStart(2,'0')}`+(weekday==='*'?'':` · ${dayText}`)
 }
 return 'Advanced schedule'
}
function dashboard(){
 const {buckets=[],totals=counts(),files=0,skipped:skips=0,recent=[]}=dashboardData||{}
 const sum=o=>statuses.reduce((n,k)=>n+o[k],0)
 const max=4*Math.ceil(Math.max(1,...buckets.map(sum))/4)
 const n=sum(totals)
 const legend=statuses.map(k=>`<span><i style="color:var(--${colors[k]})"></i>${labels[k]} <b>${totals[k]}</b></span>`).join('')
 const stats=[['Cink','blue','Sync jobs',jobs.length],['activity','purple','In progress',active.length],['success','mint','Succeeded',totals.success],['error','red','Failed',totals.error]]
 const planned=dashboardShowManual?jobs:jobs.filter(j=>j.enabled&&scheduled(j))
 return `<header><div class="grow"><h2>Sync overview</h2><small>${esc(zone)} · By start time</small></div>
 <div class="tabs">${['Today','7 days'].map((t,i)=>`<button data-do="range ${i}" aria-pressed="${week===!!i}">${t}</button>`).join('')}</div></header>
 <div class="stats">${stats.map(([k,c,l,v])=>`<article class="stat">${tile(k,c)}<div><p>${l}</p><strong>${v}</strong></div></article>`).join('')}</div>
 ${active.length?`<article><header><h2>In progress</h2></header>${jobs.filter(j=>active.includes(j.id)).sort((a,b)=>(liveProgress[a.id]?.start||0)-(liveProgress[b.id]?.start||0)).map((j,index)=>`<div class="line">${tile('activity','purple')}<div class="grow"><b><span class="run-number">${index+1}</span> ${esc(j.name)}</b><small>${esc(liveProgress[j.id]?.mode||'Sync')} · ${esc(liveProgress[j.id]?.phase||'Starting')}</small><small data-live-stats="${esc(j.id)}">${dashboardRunStats(liveProgress[j.id])}</small>
 <div class="dashboard-transfer" data-live-transfer="${esc(j.id)}">${dashboardTransfer(liveProgress[j.id])}</div></div>${btn('Progress','progress '+j.id,'progress-button','info')}</div>`).join('')}</article>`:''}
 ${networkChart()}
 <div class="grid"><article><header><h2>Sync activity</h2><small>${week?'Daily':'Every 3 hours'}</small></header>
 ${activityChart(buckets,max)}
 <div class="legend">${legend}</div></article>
 <article><header><h2>Run outcomes</h2>${icon('activity')}</header>
 ${outcomeChart(totals,n)}
 <div class="row"><div class="grow"><b>${files}</b><small>Files transferred</small></div><div><b>${skips}</b><small>Skipped files</small></div></div></article></div>
 <div class="grid"><article><header><h2>Recent activity</h2>${btn('History','history','link','clock')}</header>${runList(recent)}</article>
 <article><header><h2>${dashboardShowManual?'Sync Jobs':'Schedules'}</h2>${btn('View jobs','page 1','link')}</header>${planned.map(j=>`<div class="line dashboard-job">${tile(scheduled(j)?'clock':'Cink','blue')}<div class="grow">${esc(j.name)}<small>${esc(schedule(j))}${scheduled(j)&&!j.enabled?' · Paused':''}</small></div>
 <div class="dashboard-job-actions">${(active.includes(j.id)?[['Progress','progress','info'],['Stop sync','cancel','stop']]:[['Run sync','dashrun','play'],['Run analysis','dashanalyze','analyze']]).map(([label,action,symbol])=>iconAction(label,action+' '+j.id,symbol,action==='cancel')).join('')}${iconAction('Details','dashdetails '+j.id,'info')}</div></div>`).join('')||empty('clock',dashboardShowManual?'No sync jobs':'No active schedules',dashboardShowManual?'Create a sync job to see it here.':'Enabled schedules appear here.')}</article></div>`
}

function modal(title,html,submit,save='Save'){
 const d=document.createElement('dialog')
 d.className='app-dialog'
 d.ariaLabel=title
 d.innerHTML=`<header><h2>${esc(title)}</h2><button aria-label="Close">${icon('close')}</button></header><form>${html}<p role="alert"></p>${submit?`<footer>${btn('Cancel','close')}<button class="primary">${save}</button></footer>`:''}</form>`
 d.querySelector('form').noValidate=true
 document.body.append(d)
 d.querySelector('button').onclick=()=>d.close()
 d.onclose=()=>d.remove()
 d.showModal()
 const f=d.querySelector('form')
 f.onsubmit=async e=>{
  e.preventDefault()
  if(!submit)return
  const b=f.querySelector('footer .primary')
  b.disabled=true
  try{
   await submit(Object.fromEntries(new FormData(f)),f)
   d.close()
  }catch(err){f.querySelector('[role=alert]').textContent=err.message}
  finally{b.disabled=false}
 }
 return f
}
function runList(list){
 return list.map(r=>`<div class="line">${tile(r.status==='success'?'success':r.status==='error'||r.status==='interrupted'?'error':r.status==='cancelled'?'clock':'activity',colors[r.status])}<div class="grow">${esc(jobName(r))}<small>${esc(stamp(r.start))}</small></div>${btn(labels[r.status]||r.status,r.status==='running'?'progress '+r.job_id:'logs '+r.id,'link').replace('class="link"',`class="link" style="color:var(--${colors[r.status]})"`)}</div>`).join('')||empty('activity','No recent activity','Run a sync or analysis to see results.')
}
function formatBytes(value){
 if(value==null)return 'Unknown'
 if(value<1024)return Math.round(value)+' B'
 const units=['KiB','MiB','GiB','TiB']
 let size=value/1024,index=0
 while(size>=1024&&index<units.length-1){size/=1024;index++}
 return size.toFixed(1)+' '+units[index]
}
function speedGraph(samples=[]){
 samples=speedSeries(samples)
 const max=Math.max(1,...samples)
 const points=samples.map((v,i)=>[i*100/Math.max(1,samples.length-1),92-v/max*80])
 const path=smoothPath(points)
 const tip=i=>`${samples.length-1-i===0?'Latest':(samples.length-1-i)+'s ago'}\nTransfer speed · ${formatBytes(samples[i])}/s`
 const hits=samples.map((v,i)=>`<rect x="${i*100/samples.length}" y="0" width="${100/samples.length}" height="100" fill="transparent" data-chart-tip="${esc(tip(i))}"/>`).join('')
 return `<div class="run-graph"><svg viewBox="0 0 100 100" preserveAspectRatio="none" role="img" tabindex="0" aria-label="Transfer speed over the last 60 seconds. Use arrow keys to inspect values." data-chart-tip="${esc(samples.length?tip(samples.length-1):'No samples')}">
 <path d="M0 12H100 M0 52H100 M0 92H100" stroke="var(--edge)" stroke-width=".6" fill="none"/>
 ${path?`<path d="${path} L100 92 L0 92 Z" fill="var(--mint)" opacity=".15"/><path d="${path}" stroke="var(--mint)" stroke-width="2" vector-effect="non-scaling-stroke" fill="none"/>`:''}${hits}</svg></div>
 <small>60 seconds ago · Peak ${formatBytes(max===1?0:max)}/s · Now</small>`
}
function dashboardRunStats(p){
 const elapsed=p?.start?Math.max(0,(Date.now()-p.start*1000)/1000):p?.elapsed
 return `⏱ ${formatDuration(elapsed)} · ↓ ${formatBytes(p?.speed)}/s`
}
function dashboardTransfer(p){
 const total=p?.bytes_planned||0,done=p?.bytes_done||0
 const percent=total?Math.min(100,100*done/total):0
 return `<small>${total?formatBytes(done)+' / '+formatBytes(total)+' · '+percent.toFixed(0)+'%':'Waiting for transfer plan'}</small>
 ${transferBar(percent,true,'Download progress')}`
}
function transferBar(value,animated,label){
 const percent=Math.max(0,Math.min(100,Number(value)||0))
 return `<div class="transfer-bar ${animated?'moving':''}" role="progressbar" aria-label="${esc(label)}" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.round(percent)}"><span style="width:${percent}%"></span></div>`
}
function formatDuration(seconds){
 if(seconds==null||!Number.isFinite(seconds))return 'Unavailable'
 const n=Math.max(0,Math.floor(seconds))
 return [Math.floor(n/3600),Math.floor(n/60)%60,n%60].map(v=>String(v).padStart(2,'0')).join(':')
}
function runMetrics(p,summary={},live=false){
 if(!p)return `<div class="box">Transferred or planned ${summary.downloaded||0} · Skipped ${summary.skipped||0} · Conflicts ${summary.conflicts||0} · Errors ${summary.errors||0}</div><p>Detailed measurements were unavailable for this run.</p>`
 const percent=p.files?Math.min(100,100*p.completed/p.files):0
 const currents=p.currents?.length?p.currents:(p.current?[p.current]:[])
 const items=[...(p.items||[])].reverse()
 const groups=[
  ['scanned','Scanned files and folders',items.filter(i=>i.status!=='Skipped')],
  ['skipped','Skipped files and folders',items.filter(i=>i.status==='Skipped')]
 ]
 const transferred=p.transferred_files??summary.downloaded
 const skipped=p.skipped_files??summary.skipped
 const failed=p.failed_files??summary.errors
 const planned=p.planned_files
 const pending=planned==null?null:Math.max(0,planned-(p.transferred_files||0)-(p.failed_files||0)-(p.analyzed_files||0)-(p.rechecked_skips||0))
 const stats=[['Transferred',transferred,'transferred'],['Awaiting transfer',pending,'transferring'],['Skipped',skipped,'skipped'],['Errors',failed,'failed']]
 if(p.mode==='analysis')stats.splice(0,2,['Planned',planned??summary.downloaded,'transferring'])
 return `<div class="run-metrics">
 <div class="box"><div class="run-timing"><div><small>Started</small><b>${p.start?esc(stamp(p.start)):'Unavailable'}</b></div>
 <div><small>Time zone</small><b>${esc(zone)}</b></div><div><small>Elapsed time</small><b>⏱ ${formatDuration(p.elapsed)}</b></div></div>
 <div class="speed-stats"><div><small>Current speed · 5s</small><strong>${formatBytes(p.speed)}/s</strong></div>
 <div><small>${p.transfer_seconds==null||(p.transfer_seconds===0&&p.bytes_done>0)?'Overall average speed':'Average transfer speed'}</small><strong>${formatBytes(p.transfer_seconds===0&&p.bytes_done>0?p.overall_speed:p.average_speed)}/s</strong></div></div>
 ${speedGraph(p.samples)}</div>
 <div class="box"><b>Full sync progress</b>
 <div class="progress-label"><span>Files processed</span><b>${p.completed??0} / ${p.files??0}</b></div>
 ${transferBar(percent,live&&p.mode!=='analysis','Files processed')}
 <div class="progress-label"><span>Data transferred</span><b>${formatBytes(p.bytes_done)} / ${p.bytes_planned==null?'Calculating':formatBytes(p.bytes_planned)}</b></div>
 ${transferBar(p.bytes_planned?100*p.bytes_done/p.bytes_planned:0,live&&p.mode!=='analysis','Data transferred')}
   <small>📂 ${p.folders??0} folders discovered · ${esc(p.phase||'Scanning')}${p.queue_position?' · Queue position '+p.queue_position:''}</small>
   ${p.verification_total? `<div class="progress-label"><span>Verification reads</span><b>${formatBytes(p.verification_bytes||0)} / ${formatBytes(p.verification_total)}</b></div>
   ${transferBar(100*(p.verification_bytes||0)/p.verification_total,live,'Verification reads')}`:''}
 <small>${formatBytes(p.bytes_total)} discovered in source. Planned transfer size grows during scanning.${p.unknown_sizes?' Some file sizes are unknown.':''}</small></div>
   ${p.storage?.volumes?.length?`<div class="box"><b>Destination space check</b>
   ${p.storage.volumes.map(v=>`<p class="job-path">${esc(v.path)}</p>
   <small>Estimated writes ${formatBytes(v.required_bytes)} · Free ${formatBytes(v.available_bytes)} · Reserve ${formatBytes(v.reserve_bytes)}</small>
   <small>${v.sufficient===false?'Insufficient space':v.sufficient===null?'Some sizes unknown; checked during transfer.':'Space available at preflight.'}</small>`).join('')}
   </div>`:''}
 ${currents.length?`<div class="box"><b>Active files · ${currents.length}</b>
 ${currents.map(current=>{const verifying=current.status==='Verifying',preparing=current.status==='Preparing',reading=verifying||preparing,done=reading?current.verify_done:current.done,total=reading?current.verify_total:current.size
 return `<div class="active-transfer"><p class="job-path">${esc(current.path)}</p><small>${verifying?'Verifying':preparing?'Preparing source':'Copying'}</small>
 ${total?transferBar(100*(done||0)/total,live,verifying?'File verification':'File copy'):''}
 <small>${formatBytes(done||0)} / ${total==null?'Unknown':formatBytes(total)}</small></div>`}).join('')}</div>`:''}
 <div class="box sync-summary"><b>Sync summary</b><div class="sync-summary-grid">
 ${stats.map(([label,value,kind])=>`<div><span class="run-status ${kind}">${icon({transferred:'success',transferring:'arrow',skipped:'skipped',failed:'error'}[kind])}</span><div><small>${label}</small><b>${value??'—'}</b></div></div>`).join('')}
 </div></div>
 <div class="box"><b>Scanned files and folders</b><small>Latest 100 entries</small>
 ${groups.map(([key,label,entries])=>`<details class="scan-group" data-scan-group="${key}" ${key==='scanned'?'open':''}><summary>${label} <span>${entries.length}</span></summary><div class="run-items">
 ${entries.map(i=>`<div class="run-item"><span class="run-status ${i.directory?'entry-folder':'entry-file'}">${icon(i.directory?'folder':'file')}</span><div><span class="job-path">${esc(i.path)}</span><small>${i.directory?'Folder':'File'} · ${formatBytes(i.size)} · <span class="entry-state ${esc(i.status.toLowerCase())}">${esc(i.status)}</span></small></div></div>`).join('')||'<small>No entries in this group yet.</small>'}
 </div></details>`).join('')}</div></div>`
}
function updateProgressContent(dialog,p){
 const content=dialog.querySelector('.progress-content')
 const focusedGraph=content.querySelector('.run-graph svg:focus')
 const tipIndex=focusedGraph?.dataset.tipIndex
 const opened=new Map([...content.querySelectorAll('[data-scan-group]')].map(el=>[el.dataset.scanGroup,el.open]))
 content.innerHTML=runMetrics(p,{},true)
 content.querySelectorAll('[data-scan-group]').forEach(el=>{if(opened.has(el.dataset.scanGroup))el.open=opened.get(el.dataset.scanGroup)})
 if(focusedGraph){
  const graph=content.querySelector('.run-graph svg')
  graph?.focus({preventScroll:true})
  const hits=graph?.querySelectorAll('rect[data-chart-tip]')
  if(hits?.length&&tipIndex!=null){
   const index=Math.min(hits.length-1,Number(tipIndex))
   graph.dataset.tipIndex=index
   const r=hits[index].getBoundingClientRect()
   showChartTip(hits[index],r.left+r.width/2,r.top+r.height/2)
  }
 }
 else if(chartPointer&&dialog.contains(document.elementFromPoint(chartPointer.x,chartPointer.y))){
  const hit=document.elementFromPoint(chartPointer.x,chartPointer.y)?.closest('[data-chart-tip]')
  if(hit)showChartTip(hit,chartPointer.x,chartPointer.y)
 }
}
function openProgress(id){
 const p=liveProgress[id]
 const f=modal(jobs.find(j=>j.id===id)?.name||'Sync progress',`<div class="progress-content">${runMetrics(p,{},true)}</div>`)
 const dialog=f.closest('dialog')
 progressDialog={id,runId:p?.run_id,dialog}
 dialog.addEventListener('close',()=>{if(progressDialog?.dialog===dialog)progressDialog=null},{once:true})
}
function showRun(r,dialog){
 const c=JSON.parse(r.summary||'{}')
 const html=`<p>${esc(labels[r.status]||r.status)} · ${esc(stamp(r.end||r.start))} · ${esc(zone)}</p>
 ${runMetrics(c.progress,c)}${c.conflicts||c.removed?`<div class="box">Conflicts ${c.conflicts||0} · Removed ${c.removed||0}</div>`:''}
 <h2>Run log</h2><pre>${esc(r.logs||'No log entries')}</pre>`
 if(dialog)dialog.querySelector('.progress-content').innerHTML=html
 else modal(jobName(r),html)
}
let progressPolling=false
async function pollProgress(){
 if(!signedIn||!progressDialog||progressPolling||interactionHeld())return
 progressPolling=true
 const view=progressDialog
 try{
  const status=await api('status')
  if(progressDialog!==view||interactionHeld())return
  liveProgress=status.progress||{}
  active=status.active
  const p=liveProgress[view.id]
  if(p&&!view.runId)view.runId=p.run_id
  if(p&&p.run_id===view.runId)updateProgressContent(view.dialog,p)
  else if(view.runId){
   const run=await api('runs/'+view.runId)
   if(progressDialog!==view||interactionHeld())return
   showRun(run,view.dialog)
   progressDialog=null
   await refresh()
  }
 }catch(err){/* A run may finish just before its history record is committed. Retry on the next poll. */}
 finally{progressPolling=false}
}
let activePollPending=false
async function pollActiveJobs(){
 if(!signedIn||progressDialog||document.hidden||activePollPending||interactionHeld()||![0,1].includes(page))return
 activePollPending=true
 try{
  const status=await api('status')
  if(interactionHeld())return
  traffic=status.traffic||[]
  sampleTime=status.sample_time||0
  if(page===0&&$('#network-chart'))$('#network-chart').outerHTML=networkChart()
  const changed=JSON.stringify(status.active)!==JSON.stringify(active)
  liveProgress=status.progress||{}
  active=status.active
  if(page===0)document.querySelectorAll('[data-live-stats]').forEach(el=>{
   el.textContent=dashboardRunStats(liveProgress[el.dataset.liveStats])
  })
  if(page===0)document.querySelectorAll('[data-live-transfer]').forEach(el=>{
   el.innerHTML=dashboardTransfer(liveProgress[el.dataset.liveTransfer])
  })
  if(changed&&!$('dialog[open]'))await refresh()
 }catch{}finally{activePollPending=false}
}
function jobRow(j){
 const running=active.includes(j.id)
 return `<div class="line">${tile('Cink',running?'purple':'blue')}<div class="grow"><b>${esc(j.name)}</b>
 <small>${j.delete_extras?"Mirror":"Copy"} · ${esc(locationName(origin(j)))} → ${esc(locationName(target(j)))}</small>
 <small>${esc(schedule(j))}${scheduled(j)&&!j.enabled?' · <span class="paused">Paused</span>':''}${running?' · Running':''}</small></div>
 <div class="row">${running?btn('Cancel run','cancel '+j.id):btn('Sync now','run '+j.id,'link')}${btn('Details','details '+j.id)}</div></div>`
}
function iconAction(label,action,symbol,danger=false){
 return `<button type="button" class="icon-action ${danger?'bad':''}" data-action="${esc(action.split(' ')[0])}" data-do="${esc(action)}" title="${esc(label)}" aria-label="${esc(label)}">${icon(symbol)}</button>`
}
function jobActions(j){
 const sync=active.includes(j.id)
  ?[['Progress','progress','info'],['Cancel run','cancel','stop']]
  :[['Sync now','run','play'],['Analyze','analyze','analyze'],
    ...(scheduled(j)?[[j.enabled?'Pause schedule':'Enable schedule','toggle',j.enabled?'scheduleOff':'scheduleOn']]:[])]
 const operations=active.includes(j.id)?[['Details','details','info']]:
  [['Edit','job','edit'],['Duplicate','duplicate','copy'],['Reset state','reset','reset'],['Delete','delete','trash'],['Details','details','info']]
 const group=(label,actions)=>`<div class="action-group"><small>${label}</small><div>${actions.map(([text,action,symbol])=>
  iconAction(text,action+' '+j.id,symbol,action==='delete')).join('')}</div></div>`
 return group('Sync',sync)+group('Manage',operations)
}
function jobFolder(d,role){
 const name=dirs.find(x=>x.id===d.id)?.name||(d.remote?sourceName(d.remote):d.mount)||'Folder'
 const full=locationPath(d)
 const provider=d.remote?(sources.find(s=>s.id===d.remote)?.protocol||'Remote').toUpperCase():'Local'
 return `<div class="job-folder" title="${esc(full)}"><span class="job-folder-icon">${icon(storageSymbol(d))}</span><div><small>${role} · ${provider}</small><b>${esc(name)}</b><span class="job-folder-path">${esc(d.path||'/')}</span></div></div>`
}
function jobPage(){
 return `<article><header><h2>Sync jobs</h2>${btn('Run history','history','link','clock')}</header>
   ${jobs.length?`<div class="jobs-table"><div class="jobs-heading"><span>Sync job</span><span>Folders</span><span class="action-headings"><span>Sync</span><span>Manage</span></span></div>
   ${jobs.map(j=>`<div class="jobs-row" tabindex="0" data-job-shortcut-id="${esc(j.id)}"><div class="job-overview"><b>${esc(j.name)}</b><small>${j.sync_mode==='two_way'?'Two-way':j.delete_extras?'Mirror':'One-way'} · ${active.includes(j.id)?'In progress':'Idle'}</small>
   <div class="job-schedule">${icon('clock')}<span>${scheduled(j)?esc(schedule(j))+(j.enabled?'':' · Paused'):'Manual run'}</span></div>
   ${j.next_run?`<small>Next · ${esc(stamp(j.next_run))}</small>`:''}</div>
   <div class="job-path folder-pair">${jobFolder(origin(j),j.sync_mode==='two_way'?'Left':'Source')}<span class="folder-direction" role="img" aria-label="${j.sync_mode==='two_way'?'Both directions':'To'}">${icon(j.sync_mode==='two_way'?'mode':'arrow')}</span>${jobFolder(target(j),j.sync_mode==='two_way'?'Right':'Destination')}</div>
 <div class="job-actions grouped-actions">${jobActions(j)}</div></div>`).join('')}</div>`:empty('Cink','No sync jobs yet','Choose New sync job to connect two directories.')}</article>`
}
function details(j){
 const actions=active.includes(j.id)?[['progress','Progress'],['cancel','Cancel run']]:[['run','Sync now'],['analyze','Analyze'],['job','Edit'],...(scheduled(j)?[['toggle',j.enabled?'Pause schedule':'Enable schedule']]:[]),['duplicate','Duplicate'],['reset','Reset state'],['delete','Delete']]
 const symbols={progress:'info',cancel:'stop',run:'play',analyze:'analyze',job:'edit',toggle:j.enabled?'scheduleOff':'scheduleOn',duplicate:'copy',reset:'reset',delete:'trash'}
 const card=(symbol,color,label,value,description)=>`<div class="detail-info-card"><span class="detail-icon" style="--detail-color:var(--${color})">${icon(symbol)}</span><div><small>${label}</small><b>${esc(value)}</b><small class="job-path">${esc(description)}</small></div></div>`
 const source=origin(j),dest=target(j)
 const name=d=>dirs.find(x=>x.id===d.id)?.name||'Configured directory'
 modal(j.name,`<div class="job-detail-info">
 ${card('mode','purple','Mode',j.sync_mode==='two_way'?'Two-way':j.delete_extras?'Mirror':'One-way',j.sync_mode==='two_way'?'Shares changes between folders':j.delete_extras?'Removes destination-only files':'Keeps destination-only files')}
 ${card('clock','blue','Schedule',schedule(j),zone+(scheduled(j)&&!j.enabled?' · Paused':''))}
   ${card('folder','gold',j.sync_mode==='two_way'?'Right folder':'Destination',name(dest),locationPath(dest))}
   ${card('Cink Source','mint',j.sync_mode==='two_way'?'Left folder':'Source',name(source),locationPath(source))}</div>
 ${j.cron&&schedule(j)==='Advanced schedule'?`<small>Schedule expression · ${esc(j.cron)}</small>`:''}
 <h2>Actions</h2><div class="detail-actions">${actions.map(([a,l])=>btn(l,a+' '+j.id,'detail-action '+(a==='delete'?'bad':''),symbols[a])).join('')}
 <button type="button" data-failed-job="${esc(j.id)}">${icon('error')}Failed files</button>
 ${j.can_manage_access?'<button type="button" data-job-access="'+esc(j.id)+'">Access controls</button>':''}</div>
 <h2>Recent runs</h2>${runList(runs.filter(r=>r.job_id===j.id))}`)
}
document.addEventListener('click',async e=>{
 const button=e.target.closest('[data-failed-job]');if(!button)return
 const jid=button.dataset.failedJob
 try{
  const files=await api('jobs/'+jid+'/failed-files')
  const d=document.createElement('dialog');d.className='notice-dialog';d.setAttribute('aria-label','Failed files')
  d.innerHTML='<header><h2>Failed files</h2><button type="button" aria-label="Close">'+icon('close')+'</button></header><div class="notice-list"></div>'
  d.querySelector('button').onclick=()=>d.close()
  const list=d.querySelector('.notice-list')
  if(!files.length){const p=document.createElement('p');p.textContent='No failed files recorded.';list.append(p)}
  for(const file of files){
   const row=document.createElement('article');row.className='notice-entry error'
   const name=document.createElement('b');name.textContent=file.path
   const reason=document.createElement('small');reason.textContent=file.reason
   const retry=document.createElement('button');retry.type='button';retry.textContent='Retry file'
   retry.onclick=async()=>{try{await api('jobs/'+jid+'/retry-file','POST',{path:file.path});d.close();button.closest('dialog')?.close();message('File retry requested.');await refresh()}catch(err){message(err.message,'error')}}
   row.append(name,reason,retry);list.append(row)
  }
  d.addEventListener('close',()=>d.remove(),{once:true});document.body.append(d);d.showModal()
 }catch(err){message(err.message,'error')}
})
async function jobAction(a,j,b){
 const route='jobs/'+j.id
 if(j.delete_extras&&(a==='run'||(a==='toggle'&&!j.enabled))&&!await confirmApp(a==='run'?'Run mirror?':'Enable scheduled mirror?',`Mirror moves destination-only files in ${locationName(target(j))} to .cink-trash. Use Analyze to preview removals.`))return
 if(a==='reset'&&!await confirmApp('Reset state','Forget tracked file versions? Destination edits may no longer be recognized on the next sync.'))return
 if(a==='delete'&&!await confirmApp('Delete sync job',`Delete ${j.name} and its saved sync state? Files will remain.`))return
 if(a==='toggle')await api(route,'PUT',{...j,enabled:!j.enabled})
 else if(a==='delete')await api(route,'DELETE')
 else await api(route+'/'+(a==='analyze'?'run?analyze=true':a),'POST')
 b.closest('dialog')?.close()
 await refresh()
 message(({run:'Sync requested.',analyze:'Analysis requested.',cancel:'Stopping the run.',duplicate:'Sync job duplicated. Its schedule is paused.',reset:'Sync state reset.',toggle:j.enabled?'Automatic sync paused.':'Automatic sync enabled.',delete:'Sync job deleted.'})[a],a==='cancel'?'warning':'success')
}
document.addEventListener('click',async e=>{
 const b=e.target.closest('[data-do]')
 if(!b)return
 const [a,id]=b.dataset.do.split(' ')
 const j=jobs.find(x=>x.id===id)
 const d=b.closest('dialog')
 b.disabled=true
 try{
 switch(a){
 case 'page':setRoute(+id);drawer(false);render();$('h1').focus();window.scrollTo(0,0);if(page===0)await refreshDashboard();break
 case 'range':week=!!+id;dashboardData=null;render();await refreshDashboard();break
 case 'close':d.close();break
 case 'job':d?.close();jobForm(j);break
 case 'details':details(j);break
 case 'dashdetails':case 'dashrun':case 'dashanalyze':{
  if(!j)break
  setRoute(1);drawer(false);render();window.scrollTo(0,0)
  if(a==='dashdetails')details(j)
  else await jobAction(a==='dashrun'?'run':'analyze',j,b)
  break
 }
 case 'progress':openProgress(id);break
 case 'history':{
  const fresh=await api('runs');
  runs=fresh;modal('Run history · '+zone,runList(fresh));break
 }
 case 'logs':{
 const r=await api('runs/'+id)
 showRun(r)
 break
 }
 case 'edit-source':sourceForm(undefined,sources.find(s=>s.id===id));break
 case 'source':sourceForm();break
 case 'directory':directoryForm();break
 case 'edit-directory':directoryForm(undefined,false,dirs[+id]);break
 case 'test':{const source=sources.find(s=>s.id===id);if(source?.protocol==='sftp')await approveSSHHost(source.host,source.port);const result=await api('connections/'+id+'/test','POST');message(sourceTestResult(result));break}
 case 'remove':if(await confirmApp('Remove source','Remove this source and its saved credentials?')){await api('connections/'+id,'DELETE');await refresh()}break
 case 'browse':browser(mounts[id].id);break
 case 'forget':if(await confirmApp('Remove directory','Remove this saved directory? Files will remain.')){await api('directories/'+dirs[+id].id,'DELETE');await refresh()}break
 case 'open':{const dir=dirs[+id];if(dir.remote)remoteBrowser(dir.remote,dir.path);else browser(dir.mount,dir.path);break}
 default:await jobAction(a,j,b)
 }
 }catch(err){message(err.message,'error')}
 finally{b.disabled=false}
})
let chartTip=null,chartPointer=null
function hideChartTip(){
 chartTip?.remove()
 chartTip=null
}
function showChartTip(target,x,y){
 if(!target?.dataset.chartTip){hideChartTip();return}
 if(!chartTip||!chartTip.isConnected){
  chartTip=document.createElement('div')
  chartTip.className='chart-tooltip'
  chartTip.setAttribute('role','tooltip')
 }
 const host=target.closest('dialog')||document.body
 if(chartTip.parentElement!==host)host.append(chartTip)
 chartTip.textContent=target.dataset.chartTip
 const box=chartTip.getBoundingClientRect()
 chartTip.style.left=Math.max(8,Math.min(innerWidth-box.width-8,x+14))+'px'
 chartTip.style.top=Math.max(8,Math.min(innerHeight-box.height-8,y+14))+'px'
}
document.addEventListener('pointermove',e=>{
 chartPointer={x:e.clientX,y:e.clientY}
 showChartTip(e.target.closest('[data-chart-tip]'),e.clientX,e.clientY)
})
document.addEventListener('pointerleave',()=>{chartPointer=null;hideChartTip()})
document.addEventListener('focusin',e=>{
 const t=e.target.closest('[data-chart-tip]')
 if(t){const r=t.getBoundingClientRect();showChartTip(t,r.left+r.width/2,r.top+r.height/2)}
})
document.addEventListener('focusout',hideChartTip)
document.addEventListener('keydown',e=>{
 const graph=e.target.closest('.run-graph svg')
 if(!graph||!['ArrowLeft','ArrowRight','Escape'].includes(e.key))return
 if(e.key==='Escape'){hideChartTip();return}
 const hits=[...graph.querySelectorAll('rect[data-chart-tip]')]
 if(!hits.length)return
 e.preventDefault()
 const index=Math.max(0,Math.min(hits.length-1,Number(graph.dataset.tipIndex??hits.length-1)+(e.key==='ArrowLeft'?-1:1)))
 graph.dataset.tipIndex=index
 const r=hits[index].getBoundingClientRect()
 showChartTip(hits[index],r.left+r.width/2,r.top+r.height/2)
})
window.addEventListener('scroll',hideChartTip,true)
window.addEventListener('DOMContentLoaded',()=>{
 render()
 refresh()
 setInterval(()=>{if(!document.hidden&&!$('dialog[open]'))refresh()},8000)
 setInterval(()=>{if(!document.hidden)pollProgress()},1500)
 setInterval(pollActiveJobs,1000)
 setInterval(()=>{
  if(page===0&&!document.hidden)document.querySelectorAll('[data-live-stats]').forEach(el=>{
   el.textContent=dashboardRunStats(liveProgress[el.dataset.liveStats])
  })
 },1000)
})
function confirmApp(title,description){
 return new Promise(resolve=>{
  const f=modal(title,'<p>'+esc(description)+'</p>',async()=>{},'Confirm')
  const d=f.closest('dialog')
  f.querySelector('.primary').classList.add('destructive')
  let accepted=false
  f.addEventListener('submit',()=>{accepted=true})
  d.addEventListener('close',()=>resolve(accepted),{once:true})
 })
}
function networkChart(){
 const rates=speedSeries(traffic)
 const max=Math.max(1,...rates)
 const unit=max>=1048576?1048576:1024
 const label=unit===1024?'KiB/s':'MiB/s'
 const path=smoothPath(rates.map((v,i)=>[i*100/Math.max(1,rates.length-1),95-v/max*85]))
 const hits=rates.map((v,i)=>`<rect x="${i*100/rates.length}" y="0" width="${100/rates.length}" height="100" fill="transparent" data-chart-tip="${esc(stamp(sampleTime-59+i)+' · '+formatBytes(v)+'/s')}"/>`).join('')
 return `<article id="network-chart"><header><div><h2>Transfer speed</h2><small>All active sync payloads · 5-second average</small></div><strong>${((rates.at(-1)||0)/unit).toFixed(2)} ${label}</strong></header>
 <div class="network"><svg viewBox="0 0 100 100" preserveAspectRatio="none" role="img" aria-label="Remote download speed over the last 60 seconds"><defs><linearGradient id="network-fill" x1="0" y1="0" x2="0" y2="1"><stop stop-color="var(--mint)" stop-opacity=".36"/><stop offset="1" stop-color="var(--mint)" stop-opacity=".02"/></linearGradient></defs><path d="M0 10H100 M0 52H100 M0 95H100" stroke="var(--edge)" stroke-width=".5" fill="none"/><path d="${path} L100 95 L0 95 Z" fill="url(#network-fill)"/><path d="${path}" stroke="var(--mint)" stroke-width="2.5" vector-effect="non-scaling-stroke" fill="none"/>${hits}</svg></div>
 <div class="row" style="justify-content:space-between"><small>60s ago</small><small>Peak ${(max===1?0:max/unit).toFixed(2)} ${label}</small><small>Now</small></div></article>`
}

