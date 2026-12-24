function resourceAction(label,action,symbol,bad=false){return '<button type="button" class="resource-action '+(bad?'bad':'')+'" title="'+esc(label)+'" aria-label="'+esc(label)+'" data-do="'+esc(action)+'">'+icon(symbol)+'</button>'}
function resourceAccess(kind,id){return '<button type="button" class="resource-action" title="Access controls" aria-label="Access controls" data-resource-access="'+kind+'" data-resource-id="'+esc(id)+'">'+icon('sftp')+'</button>'}
paths.testConnection='M8 8l3-3a5 5 0 0 1 7 7l-3 3M16 16l-3 3a5 5 0 0 1-7-7l3-3M8 16l8-8'
let dirs=[],migratingDirs=false
async function migrateDirectories(){
 if(migratingDirs)return
 let legacy
 try{legacy=JSON.parse(localStorage.getItem('cinkDirs')||'[]')}catch{return}
 if(!legacy.length)return
 migratingDirs=true
 try{
  for(const d of legacy)await api('directories','POST',{name:d.name,mount:d.mount||null,connection_id:d.remote||null,path:d.path||''})
  localStorage.removeItem('cinkDirs')
  await refresh()
 }catch(err){message('Could not import saved directories. Please try again.','error')}
 finally{migratingDirs=false}
}
const origin=j=>({id:j.source_directory,remote:j.source_type==='connection'?j.source_connection:null,mount:j.source_mount,path:j.source_path})
const target=j=>({id:j.dest_directory,remote:j.dest_connection,mount:j.dest_mount,path:j.dest_path})
const sourceName=id=>sources.find(s=>s.id===id)?.name||'Missing source'
function locationPath(d){
 const relative=(d.path||'').replace(/^\/+|\/+$/g,'')
 if(d.remote){
  const s=sources.find(x=>x.id===d.remote)
  if(!s)return 'Unavailable source'
  const path=[(s.path||'').replace(/^\/+|\/+$/g,''),relative].filter(Boolean).join('/')
  return s.protocol+'://'+s.host+(s.port?':'+s.port:'')+'/'+path
 }
 const root=mounts.find(m=>m.id===d.mount)?.path||d.mount||''
 return root.replace(/[\\/]+$/,'')+(relative?'/'+relative:'')||'/'
}
function directoryLabel(d){
 const name=d.name||dirs.find(x=>x.id===d.id)?.name
 return (name?name+' · ':'')+locationPath(d)
}
function storageSymbol(d){
 return d.remote?(sources.find(s=>s.id===d.remote)?.protocol||'folder'):'folder'
}
const locationName=d=>(d.remote?sourceName(d.remote):d.mount)+'/'+(d.path||'').replace(/^\/+/,'')
const available=d=>d.remote?sources.some(s=>s.id===d.remote):mounts.some(m=>m.available&&m.id===d.mount)
const option=(v,label)=>`<option value="${esc(v)}">${esc(label)}</option>`
const field=(label,name,value='',extra='')=>`<label>${label}<input name="${name}" value="${esc(value)}" ${extra}></label>`
function sourcePage(){
 return `<article><header><h2>Remote sources</h2><small>${sources.length} saved</small></header>${sources.map(s=>`<div class="line">${tile(s.protocol,{sftp:'mint',ftp:'gold',ftps:'blue',webdav:'purple',smb:'blue'}[s.protocol])}<div class="grow"><b>${esc(s.name)}</b><small>${esc(s.protocol.toUpperCase())} · ${esc(s.host)}:${s.port}${esc(s.path)}</small><small>Credentials saved · ${esc(s.username)}</small></div><div class="row">${resourceAction('Edit source','edit-source '+s.id,'edit')}${resourceAction('Remove source','remove '+s.id,'trash',true)}${resourceAction('Test connection','test '+s.id,'testConnection')}${s.can_manage_access?resourceAccess('source',s.id):''}</div></div>`).join('')||empty(pages[3],'No remote sources','Add an account to use its folders in Cink.')}</article>
 <article><header><h2>Local source</h2><span class="paused">Built in</span></header><p>Uses folders mounted into the app by the host. Select a mount and root folder in Cink Directories.</p><button data-local-directories>Manage local directories</button></article>`
}
function sourceTestResult(result){
 return result.file_read?'Connection successful. Folder and file access verified.':'Connection successful. Folder access verified.'
}
async function approveSSHHost(host,port){
 const address={host:host.trim().toLowerCase(),port:Number(port)}
 const result=await api('ssh/inspect','POST',address)
 if(result.approved)return
 const warning=result.previous?'The saved SSH fingerprint has changed. ':''
 if(!await confirmApp('Review SSH server key',warning+'Verify this fingerprint with your server administrator before approving '+address.host+':'+address.port+' · '+result.fingerprint))throw Error('SSH host key approval cancelled.')
 await api('ssh/approve','POST',{...address,fingerprint:result.fingerprint,previous:result.previous})
}
function sourceForm(done, source){
 const share=source?.protocol==='smb'?(source.path.split('/').filter(Boolean)[0]||''):''
 const folder=source?.protocol==='smb'?'/'+source.path.split('/').filter(Boolean).slice(1).join('/'):(source?.path??'/')
 const f=modal(source?'Edit source':'Add source',`
 <label>Storage type<select name="protocol">${Object.entries({sftp:'SFTP (SSH)',ftp:'FTP',webdav:'WebDAV (HTTPS)',smb:'SMB / Windows share',ftps:'FTP with explicit TLS'}).map(([p,label])=>option(p,label)).join('')}</select></label>
 ${field('Source name','name',source?.name??'','required placeholder="Home server"')}
 <div class="pair">${field('Server hostname','host',source?.host??'','required placeholder="files.example.com"')}${field('Port','port',source?.port??'','type="number" min="1" max="65535"')}</div>
 <div class="smb-fields" hidden>${field('Share name','share',share,'placeholder="Media"')}</div>
 <div class="pair">${field('Username','username',source?.username??'','required autocomplete="username"')}${field(source?'Password (leave blank to keep)':'Password','password','',(source?'':'required ')+'type="password" autocomplete="new-password"')}</div>
 <div class="source-path">${field('Folder path on server','path',folder,'required')}<button type="button" class="browse-source">${icon(pages[2])} Browse folders</button></div>
 <label hidden><input type="checkbox" name="verify_tls" checked>Verify TLS certificates</label>
 <p class="bad"></p><button type="button" class="source-test">Test connection</button>
 <small role="status" class="source-result"></small>`,async data=>{
 await approveHost(data)
 const result=await api(source?'connections/'+source.id:'connections',source?'PUT':'POST',payload(data))
 await refresh()
 done?.(result.id)
 },'Save source')
 const {protocol,port,verify_tls}=f.elements
 function payload(data){
  data.port=Number(data.port)||Number(port.placeholder)
  data.verify_tls=!!data.verify_tls
  if(data.protocol==='smb'){
   if(!data.share.trim()||/[\\/:]/.test(data.share))throw Error('Enter a single SMB share name.')
   data.path='/'+data.share.trim()+'/'+data.path.replace(/^\/+|\/+$/g,'')
  }
  delete data.share
  if(source && !data.password)delete data.password
  return data
 }
 if(source)protocol.value=source.protocol
 function update(){
 port.placeholder={sftp:f.elements.host.value.trim().toLowerCase()==='sftp.seedr.cc'?2222:22,ftps:21,webdav:443,ftp:21,smb:445}[protocol.value]
 const smb=protocol.value==='smb'
 f.querySelector('.smb-fields').hidden=!smb
 f.elements.share.required=smb
 verify_tls.parentElement.hidden=true
 f.querySelector('.bad').textContent=protocol.value==='ftp'?'This connection sends credentials and files without encryption.':protocol.value==='sftp'?'Test the connection to review and approve the SSH server fingerprint.':protocol.value==='ftps'?'Use explicit FTPS (AUTH TLS).':smb?'SMB encryption is required. For a domain account, enter DOMAIN\\username.':'Use the HTTPS server hostname and enter the WebDAV folder path separately.'
 }
 async function approveHost(data){
  if(data.protocol!=='sftp')return
  await approveSSHHost(data.host,Number(data.port)||Number(port.placeholder))
 }
 const test=f.querySelector('.source-test'),status=f.querySelector('.source-result')
 f.querySelector('.browse-source').onclick=async()=>{
  try{
   if(!validateForm(f))return
   const data=Object.fromEntries(new FormData(f))
   await approveHost(data)
   const start=data.path.replace(/^\/+|\/+$/g,'')
   const base=payload({...data})
   const share=data.protocol==='smb'?data.share.trim():''
   base.path=share?'/'+share:'/'
   remoteBrowser(null,start,p=>{f.elements.path.value='/'+p;f.elements.path.dispatchEvent(new Event('input'))},
    p=>api('connections/browse?'+new URLSearchParams({path:p,...(source?{connection_id:source.id}:{})}),'POST',base))
  }catch(err){status.textContent=err.message}
 }
 let revision=0
 f.addEventListener('input',()=>{revision++;status.textContent='';update()})
 test.onclick=async()=>{
  if(!validateForm(f))return
  const version=revision
  test.disabled=true
  status.textContent='Testing…'
  try{
   const data=Object.fromEntries(new FormData(f))
   await approveHost(data)
   const result=await api(source?'connections/'+source.id+'/preview':'connections/test','POST',payload(data))
   if(version===revision){status.textContent=sourceTestResult(result);message(status.textContent)}
  }catch(err){if(version===revision){status.textContent=err.message;message(err.message,'error')}}
  finally{test.disabled=false}
 }
 protocol.onchange=()=>{port.value='';update()}
 port.oninput=update
 update()
}
function directoryPage(){
 return `<article><header><h2>Saved directories</h2></header>
   ${dirs.map((d,i)=>`<div class="line">${tile(storageSymbol(d),d.remote?'blue':'gold')}<div class="grow"><b>${esc(d.name)}</b><small>${esc(locationName(d))}${available(d)?'':' · Unavailable'}</small></div>${resourceAction('Edit directory','edit-directory '+i,'edit')}${resourceAction('Remove directory','forget '+i,'trash',true)}${d.can_manage_access?resourceAccess('directory',d.id):''}</div>`).join('')||empty(pages[2],'No directories saved','Add a mounted folder or remote path.')}</article>
 <article><h2>Mounted storage</h2>${mounts.map(m=>`<div class="line">${tile(pages[2],'blue')}<div class="grow">${esc(m.id)}<small>${esc(m.path)} · ${m.available?'Available':'Unavailable'}</small></div>${m.can_manage_access?resourceAccess('mount',m.id):''}</div>`).join('')||'<p>No mounts configured.</p>'}</article>`
}
function directoryForm(done,destination=false,existing){
 const f=modal(existing?'Edit directory':'Add directory',`
 ${field('Directory name','name',existing?.name||'','required placeholder="Downloads"')}
 <label>Storage source<select required name="endpoint"></select></label>
 ${done?'':'<button type="button" class="link add">'+icon('plus')+'Add source</button>'}
 <div class="box">
 ${field('Folder path','path','','placeholder="Leave blank for the root"')}
 <button class="browse" type="button">${icon(pages[2])} Browse or create folder</button>
 <small></small></div>
 <p>Directories are saved on the server for reuse in sync jobs.</p><small>General users access directories through File Manager. Directory access rules also apply there.</small>`,async data=>{
 const remote=data.endpoint.startsWith('r')
 const path=data.path.replace(/^\/+|\/+$/g,'')
 if(path.includes('\\')||path.split('/').some(x=>x==='..'||x==='.'))throw Error('Choose a path inside the source root.')
 const d={name:data.name.trim(),path,...(remote?{remote:data.endpoint.slice(1)}:{mount:data.endpoint.slice(1)})}
 if(!d.name)throw Error('Enter a directory name.')
 if(!remote)await api('files?'+new URLSearchParams({mount:d.mount,path}))
 const result=await api(existing?'directories/'+existing.id:'directories',existing?'PUT':'POST',{name:d.name,path,mount:d.mount||null,connection_id:d.remote||null})
 d.id=result.id
 await refresh()
 render()
 done?.(d)
 },'Save directory')
 const {endpoint,path}=f.elements
 const browse=f.querySelector('.browse')
 function change(){
 path.value=''
 const remote=endpoint.value.startsWith('r')
 browse.hidden=!endpoint.value
 f.querySelector('small').textContent=remote?'Browse folders under the configured remote root.':!endpoint.value?'No available storage source.':'Choose an existing folder or create one while browsing.'
 }
 function populate(id){
 endpoint.innerHTML=mounts.filter(m=>m.available).map(m=>option('m'+m.id,'Local storage · '+m.id)).join('')+sources.filter(s=>!destination||['sftp','smb','webdav'].includes(s.protocol)).map(s=>option('r'+s.id,s.protocol.toUpperCase()+' · '+s.name)).join('')
 if(id)endpoint.value='r'+id
 change()
 }
 populate()
 if(existing){endpoint.value=existing.remote?'r'+existing.remote:'m'+existing.mount;change();path.value=existing.path}
 endpoint.onchange=change
 if(!done)f.querySelector('.add').onclick=()=>sourceForm(populate)
 browse.onclick=()=>endpoint.value.startsWith('r')?remoteBrowser(endpoint.value.slice(1),path.value,p=>path.value=p):browser(endpoint.value.slice(1),'',p=>path.value=p)
}
function jobForm(j){
 const f=modal(j?'Edit sync job':'New sync job',`
 <section class="sync-mode-options" aria-label="Sync direction">
 <h3>Sync direction</h3>
 ${[['one_way','One-way sync','Copy changes from source to destination.','arrow'],['two_way','Two-way sync','Share changes between both folders.','mode']].map(([v,title,desc,symbol])=>`<label class="sync-mode-card"><input type="radio" name="sync_mode" value="${v}" ${(j?.sync_mode||'one_way')===v?'checked':''}>${icon(symbol)}<span><b>${title}</b><small>${desc}</small></span></label>`).join('')}
 <small class="two-way-help" hidden>Two-way sync restores missing files from the other folder. When both sides change, the left folder wins and the right folder’s version is preserved as a hidden conflict copy. Deletions are never propagated. Files are verified and transferred sequentially. Interrupted files can be retried on the next run.</small>
 </section>
 ${field('Sync job name','name',j?.name,'required placeholder="Weekly media backup"')}
 ${['From · Source directory','To · Destination directory'].map((label,i)=>`<div class="box"><label><span class="directory-role">${label}</span><select required name="dir${i}"></select></label>${['admin','network'].includes(authState?.role)?`<button type="button" class="link">${icon('plus')}Add directory</button>`:''}</div>`).join('')}
 <small class="directory-help"></small>
 <div class="box"><h3>Sync settings</h3>
 <div class="setting-group"><label>Queue priority <select name="priority">${[[0,'Low'],[1,'Normal'],[2,'High']].map(([v,l])=>`<option value="${v}" ${v===(j?.priority??1)?'selected':''}>${l}</option>`).join('')}</select></label>
 <small>Higher priority jobs run first when multiple jobs are waiting. Running jobs finish before the next begins.</small></div>
 <div class="one-way-only"><div class="setting-group"><fieldset class="connection-count"><legend>Simultaneous file transfers</legend><div>${[1,2,3,4].map(n=>`<label><input type="radio" name="parallel_transfers" value="${n}" ${n===(j?.parallel_transfers||1)?'checked':''}><span>${n}</span></label>`).join('')}</div></fieldset>
 <small>Higher values use more connections and disk bandwidth. Mirror removals wait for all transfers to succeed.</small></div>
 <div class="setting-group"><label class="switch"><input type="checkbox" name="verify_contents" ${j?.verify_contents?'checked':''}><span class="switch-track" aria-hidden="true"></span>Compare local file contents</label>
 <small>Read equal-size local files to detect changes even when timestamps match. This adds disk reads.</small></div></div>
 <div class="one-way-only"><label class="switch"><input type="checkbox" name="watch_enabled" ${j?.watch_enabled?'checked':''}><span class="switch-track" aria-hidden="true"></span>Monitor local source folder</label>
 <label>Quiet period in seconds <input type="number" min="10" max="86400" name="watch_delay" value="${j?.watch_delay??60}"></label>
 <small>Local folders are checked every 15 seconds. A sync starts after changes settle. Monitoring runs independently of the schedule.</small></div>
 <h3>Transfer safety</h3>
 <div class="setting-group"><label class="switch"><input type="checkbox" name="verify_transfers" ${j?.verify_transfers===false||j?.verify_transfers===0?'':'checked'}><span class="switch-track" aria-hidden="true"></span>Verify transferred files</label>
 <small>Read back each staged file and compare its checksum before publishing. This adds disk or network reads. Two-way conflict detection still compares existing files.</small></div>
 <div class="one-way-only"><label>Maximum attempts <input type="number" name="retry_attempts" min="1" max="8" required value="${j?.retry_attempts??3}"></label>
 <label>Retry delay in seconds <input type="number" name="retry_delay" min="1" max="60" required value="${j?.retry_delay??1}"></label></div>
 <label>Minimum free space in MiB <input type="number" name="reserve_mib" min="0" max="1048576" required value="${j?.reserve_mib??0}"></label>
 <small>Transfers stop when the destination cannot accommodate the file and reserved space.</small>
 <div class="one-way-only"><label>Cink Trash retention in days <input type="number" min="0" max="3650" name="trash_retention_days" value="${j?.trash_retention_days??0}"></label>
 <small>Zero keeps recovery folders indefinitely. Positive values permanently delete expired run folders, including anything added inside them. Cleanup checks hourly.</small></div>
 <details ${j?.bandwidth?.rate_kib||j?.bandwidth?.scheduled_kib!=null?'open':''}><summary>Bandwidth limits</summary>
 <label>Normal limit (KiB/s) <input type="number" min="0" max="10485760" name="rate_kib" value="${j?.bandwidth?.rate_kib??0}"></label>
 <label>Scheduled limit (KiB/s) <input type="number" min="0" max="10485760" name="scheduled_kib" value="${j?.bandwidth?.scheduled_kib??''}"></label>
 <div class="pair"><label>From <input type="time" name="bandwidth_start" value="${esc(j?.bandwidth?.start||'')}"></label><label>Until <input type="time" name="bandwidth_end" value="${esc(j?.bandwidth?.end||'')}"></label></div>
 <small>Zero means unlimited. Leave the scheduled limit and times blank to disable the daily schedule. Times use ${esc(zone)}. Parallel transfers share the job limit.</small></details>
 <div class="one-way-only"><label class="switch"><input type="checkbox" name="delete_extras" ${j?.delete_extras?'checked':''}><span class="switch-track" aria-hidden="true"></span>Mirror · Remove destination-only files</label>
 <small>Leave off to copy and keep extra files. Mirror moves matching extras to .cink-trash, even when the source is empty. Hidden files, conflict copies and folders stay in place. Use Analyze to preview removals.</small></div></div>

 <div class="box schedule-editor"><h3>Schedule</h3><small>Runs use the server time zone ${esc(zone)}.</small>
 <label class="switch"><input type="checkbox" name="enabled" ${j&&!j.enabled?'':'checked'}><span class="switch-track" aria-hidden="true"></span>Run sync automatically</label>
 <div class="schedule-fields">
 <label>Repeat<select name="mode">${[['daily','Daily'],['weekly','Weekly'],['monthly','Monthly'],['minutes','Every few minutes'],['hours','Every few hours'],['cron','Advanced cron']].map(([v,l])=>option(v,l)).join('')}</select></label>
 <div class="pair repeat"><label>Every<input type="number" name="every" min="1" max="59" value="1"></label><label class="unit"> </label></div>
 <label class="time-field"><span class="time-label">Time</span><input type="time" name="time" value="02:00"></label>
 <small class="hours-help" hidden>Repeats from the start time on each selected day.</small>
 <small class="minutes-help" hidden>Minute repeats start at minute 00 of each hour. For example, 45 minutes runs at :00 and :45.</small>
 <div class="days"><small>Allowed weekdays</small>${['Mon','Tue','Wed','Thu','Fri','Sat','Sun'].map((d,i)=>`<label><input type="checkbox" name="day${i}" checked>${d}</label>`).join('')}</div>
 <label class="month-day">Day of month<input type="number" name="monthday" min="1" max="28" value="1"></label>
 <label class="cron-field">Cron expression<input name="cron" placeholder="0 2 * * mon-fri"></label>
 <div class="box"><b>Schedule summary</b><small class="summary"></small></div></div></div>
 <details ${j?.include_patterns||j?.exclude_patterns||Object.values(j?.file_rules||{}).some(v=>v!==null&&v!=='')?'open':''}><summary>File filters</summary><small>One name or directory pattern per line</small>${['include','exclude'].map(k=>`<label>${k==='include'?'Include':'Exclude'}<textarea name="${k}_patterns">${esc(j?.[k+'_patterns'])}</textarea></label>`).join('')}
 <label>Extensions <input name="rule_extensions" placeholder="mp4, mkv" value="${esc(j?.file_rules?.extensions||'')}"></label>
 <div class="pair">${[['min_size_mib','Minimum size (MiB)'],['max_size_mib','Maximum size (MiB)'],['min_age_minutes','Minimum age (minutes)'],['max_age_minutes','Maximum age (minutes)']].map(([key,label])=>`<label>${label}<input type="number" min="0" step="any" name="rule_${key}" value="${j?.file_rules?.[key]??''}"></label>`).join('')}</div>
 <small>Leave limits blank to include all sizes or ages. Files with unknown required metadata are skipped. Mirror applies these rules to destination-only files too.</small></details>`,async data=>{
 const a=choices[data.dir0],b=choices[data.dir1]
 if(!available(a)||!available(b))throw Error('Choose available directories.')
 if(data.watch_enabled&&a.remote)throw Error('Folder monitoring requires a local source.')
 if(b.remote&&(data.delete_extras||Number(data.trash_retention_days)))throw Error('Mirror and Trash retention require a local destination.')
 const clean=p=>(p||'').split('/').filter(Boolean).join('/')
 const src=clean(a.path),dst=clean(b.path)
 if(!a.remote&&a.mount===b.mount&&[src,dst].some(p=>!p||[src,dst].every(x=>(x+'/').startsWith(p+'/'))))throw Error('Choose separate folders that do not contain each other.')
 if(!data.name.trim())throw Error('Enter a sync job name.')
 if(data.enabled&&data.mode!=='monthly'&&data.mode!=='cron'&&!days.some((d,i)=>data['day'+i]))throw Error('Select at least one weekday.')
 if(data.enabled&&['minutes','hours'].includes(data.mode)&&(!Number.isInteger(Number(data.every))||Number(data.every)<1||Number(data.every)>(data.mode==='hours'?24:59)))throw Error('Enter a valid repeat interval.')
 if(data.cron&&data.cron.trim().split(/\s+/).length!==5)throw Error('Enter all five cron fields.')
 if(data.delete_extras){
 const response=await fetch('/openapi.json',{cache:'no-store'})
 const schema=response.ok?await response.json():null
 if(!schema?.components?.schemas?.Job?.properties?.delete_extras)throw Error('This server cannot save Mirror. Restart Cink with the updated backend and try again.')
 }
 if(data.delete_extras&&!await confirmApp('Save mirror job?',`Manual and scheduled runs will remove destination-only files from ${locationName(b)}, including files Cink never copied. Recover them from .cink-trash. An empty source can remove all matching files.`))throw Error('Mirror was not saved.')
 if(Number(data.trash_retention_days)>0&&Number(data.trash_retention_days)!==(j?.trash_retention_days||0)&&!await confirmApp('Enable automatic Trash cleanup?','Expired Cink Trash run folders will be permanently deleted, including anything added inside them.'))throw Error('Cleanup setting was not saved.')
 await api(j?'jobs/'+j.id:'jobs',j?'PUT':'POST',{
 name:data.name.trim(),source_type:a.remote?'connection':'local',source_connection:a.remote||null,source_mount:a.remote?null:a.mount,source_path:src,dest_mount:b.mount||'',dest_connection:b.remote||null,dest_path:dst,source_directory:a.id||null,dest_directory:b.id||null,
 sync_mode:data.sync_mode||'one_way',delete_extras:!!data.delete_extras,parallel_transfers:Number(data.parallel_transfers)||1,interval:0,cron:data.enabled?(data.cron?.trim()||'0 0 1 * *'):'',automatic:!!data.enabled,
 priority:Number(data.priority??1),
 verify_contents:!!data.verify_contents,verify_transfers:!!data.verify_transfers,
 watch_enabled:!!data.watch_enabled,watch_delay:Number(data.watch_delay)||60,
 trash_retention_days:Number(data.trash_retention_days)||0,
 retry_attempts:Number(data.retry_attempts)||j?.retry_attempts||3,retry_delay:Number(data.retry_delay)||j?.retry_delay||1,reserve_mib:Number(data.reserve_mib),
 file_rules:{extensions:data.rule_extensions||'',...Object.fromEntries(['min_size_mib','max_size_mib','min_age_minutes','max_age_minutes'].map(k=>[k,data['rule_'+k]===''||data['rule_'+k]==null?null:Number(data['rule_'+k])]))},
 bandwidth:{rate_kib:Number(data.rate_kib)||0,scheduled_kib:data.scheduled_kib===''?null:Number(data.scheduled_kib),start:data.bandwidth_start||'',end:data.bandwidth_end||''},
 schedule_ui:readSchedule(),
 enabled:!!data.enabled&&(!j||!scheduled(j)||j.enabled),include_patterns:data.include_patterns,exclude_patterns:data.exclude_patterns})
 await refresh()
 },'Save sync job')
 const choices=[...dirs.filter(available)]
 for(const m of mounts.filter(m=>m.available)){
  if(!choices.some(d=>!d.remote&&d.mount===m.id&&!(d.path||'').split('/').filter(Boolean).length))
   choices.push({mount:m.id,path:'',name:'Local · '+m.id})
 }
 const selects=[f.elements.dir0,f.elements.dir1]
 const cleanPath=p=>(p||'').split('/').filter(Boolean).join('/')
 function findCurrent(d){
  const index=choices.findIndex(x=>d.id?x.id===d.id:(x.remote||null)===(d.remote||null)&&(x.mount||null)===(d.mount||null)&&cleanPath(x.path)===cleanPath(d.path))
  if(index>=0)return index
  choices.push(d)
  return choices.length-1
 }
 const selected=j?[findCurrent(origin(j)),findCurrent(target(j))]:['','']
 function populate(i,value){
 const select=selects[i]
  select.innerHTML=option('','Choose directory')+choices.map((d,k)=>i&&d.remote&&!['sftp','smb','webdav'].includes(sources.find(s=>s.id===d.remote)?.protocol)?'':option(k,directoryLabel(d))).join('')
 select.value=value
 }
 selects.forEach((s,i)=>{
 populate(i,selected[i])
 const add=s.closest('.box').querySelector('button')
 if(add)add.onclick=()=>directoryForm(d=>{
 const index=findCurrent(d)
 selects.forEach((el,k)=>populate(k,k===i?index:el.value))
 },!!i)
 })

 const {mode,enabled}=f.elements
 f.classList.add('job-editor')
 function updateDirection(){
  const two=f.elements.sync_mode.value==='two_way'
  const labels=two?['Left folder','Right folder']:['From · Source directory','To · Destination directory']
  f.querySelectorAll('.directory-role').forEach((el,i)=>el.textContent=labels[i])
  f.querySelector('.directory-help').textContent=two
   ?'Both folders can use local storage, SFTP, SMB or WebDAV.'
   :'Remote destinations support SFTP, SMB and WebDAV. Mirror and Trash retention require a local destination.'
  f.querySelector('.two-way-help').hidden=!two
  f.querySelectorAll('.one-way-only').forEach(el=>{
   el.hidden=two
   el.querySelectorAll('input').forEach(input=>input.disabled=two)
  })
 }
 f.querySelectorAll('[name="sync_mode"]').forEach(el=>el.addEventListener('change',updateDirection))
 updateDirection()
 f.elements.parallel_transfers.value=j?.parallel_transfers||1
 const q=x=>f.querySelector(x)
 const days=['mon','tue','wed','thu','fri','sat','sun']
 let original=j?.cron||''
 function readSchedule(){
  return {mode:mode.value,every:f.elements.every.value,time:f.elements.time.value,
   monthday:f.elements.monthday.value,cron:f.elements.cron.value,
   days:days.map((_,i)=>f.elements['day'+i].checked)}
 }
 function expression(){
 const m=mode.value, n=+f.elements.every.value
 const [h,min]=(f.elements.time.value||'02:00').split(':').map(Number)
 const selected=days.filter((d,i)=>f.elements['day'+i].checked)
 const dow=selected.length===7?'*':selected.join(',')
 if(m==='cron')return f.elements.cron.value.trim()
 if(m==='minutes')return `*/${n} * * * ${dow}`
 if(m==='hours')return `${min} ${n>23-h?h:`${h}-23/${n}`} * * ${dow}`
 if(m==='monthly')return `${min} ${h} ${f.elements.monthday.value} * *`
 return `${min} ${h} * * ${dow}`
 }
 function update(){
 const m=mode.value,on=enabled.checked
 q('.schedule-fields').hidden=!on
 q('.repeat').hidden=!['minutes','hours'].includes(m)
 q('.unit').textContent=m==='minutes'?'Minutes':'Hours'
 f.elements.every.max=m==='hours'?'24':'59'
 q('.time-label').textContent=m==='hours'?'Start time':'Time'
 q('.hours-help').hidden=m!=='hours'
 q('.minutes-help').hidden=m!=='minutes'
 q('.time-field').hidden=!['daily','weekly','monthly','hours'].includes(m)
 q('.days').hidden=['monthly','cron'].includes(m)
 q('.month-day').hidden=m!=='monthly'
 q('.cron-field').hidden=m!=='cron'
 q('.summary').textContent=!on?'Manual runs only · '+zone:schedule({cron:expression()})+' · '+zone
 }
 mode.value='monthly'
 if(original){
  const [min,hour,day,month,weekday]=original.trim().split(/\s+/)
  if(month==='*'&&day!=='*'&&/^\d+$/.test(day)&&/^\d+$/.test(min)&&/^\d+$/.test(hour)&&weekday==='*'){
   mode.value='monthly';f.elements.monthday.value=day
   f.elements.time.value=hour.padStart(2,'0')+':'+min.padStart(2,'0')
  }else if(month==='*'&&day==='*'&&/^\d+$/.test(min)&&/^\d+$/.test(hour)&&
    (weekday==='*'||weekday.split(',').every(d=>days.includes(d)))){
   mode.value=weekday==='*'?'daily':'weekly'
   f.elements.time.value=hour.padStart(2,'0')+':'+min.padStart(2,'0')
   if(weekday!=='*')days.forEach((d,i)=>f.elements['day'+i].checked=weekday.split(',').includes(d))
  }else mode.value='cron'
 }else if(j?.interval){mode.value='minutes';f.elements.every.value=Math.max(1,Math.round(j.interval/60))}
 enabled.checked=!!(j&&scheduled(j))
 f.elements.cron.value=original
 const saved=j?.schedule_ui
 if(saved){
  if(['daily','weekly','monthly','minutes','hours','cron'].includes(saved.mode))mode.value=saved.mode
  for(const key of ['every','time','monthday','cron'])if(saved[key]!=null)f.elements[key].value=saved[key]
  if(Array.isArray(saved.days))days.forEach((_,i)=>f.elements['day'+i].checked=!!saved.days[i])
 }
 f.addEventListener('input',update)
 update()
 const submit=f.onsubmit
 // Store the generated expression through the existing job submission.
 f.addEventListener('formdata',e=>{
 e.formData.set('cron',enabled.checked?expression():'')
 e.formData.set('interval',0)
 })
}
