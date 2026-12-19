const fmState={sources:[],location:null,items:[],clipboard:null,search:'',sequence:0,view:'list',selected:new Set()}
const fmKey=s=>s.kind+':'+s.id
const fmPath=(p,n)=>[p,n].filter(Boolean).join('/')
const fmGlyphs={
 folder:'M3 6h7l2 3h9v11H3z',
 video:'M3 6h18v12H3zM10 9l5 3-5 3z',
 audio:'M9 17V5l11-2v12M9 17a3 3 0 1 1-6 0 3 3 0 0 1 6 0m11-2a3 3 0 1 1-6 0 3 3 0 0 1 6 0',
 image:'M3 4h18v16H3zM3 16l5-6 5 5 3-3 5 5M16 8h.1',
 text:'M6 3h9l4 4v14H6zM9 11h7M9 15h7M9 18h4',
 pdf:'M6 3h9l4 4v14H6zM9 17c4-5 5-10 3-10-2 0 0 7 5 9-3-2-8-2-8 1z',
 archive:'M5 3h14v18H5zM11 3v3h2v3h-2v3h2v4h-2z',
 file:'M6 3h9l4 4v14H6zM15 3v5h4',
 cut:'M8 8l13 12M8 16L21 4M8 8a3 3 0 1 1-6 0 3 3 0 0 1 6 0m0 8a3 3 0 1 1-6 0 3 3 0 0 1 6 0',
 more:'M5 12h.1M12 12h.1M19 12h.1'
}
document.addEventListener('click',e=>{
 for(const menu of document.querySelectorAll('.fm-menu[open]'))if(!menu.contains(e.target))menu.open=false
})
document.addEventListener('toggle',e=>{
 const menu=e.target
 if(!menu.matches?.('.fm-menu')||!menu.open)return
 for(const other of document.querySelectorAll('.fm-menu[open]'))if(other!==menu)other.open=false
 const rect=menu.getBoundingClientRect()
 menu.classList.toggle('fm-open-up',window.innerHeight-rect.bottom<260&&rect.top>260)
},true)
const fmIcon=k=>`<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${k==='more'?3:1.8}" stroke-linecap="round" stroke-linejoin="round"><path d="${fmGlyphs[k]}"/></svg>`
function fmType(item){
 if(item.is_directory)return 'folder'
 const ext=item.name.split('.').pop().toLowerCase()
 for(const [type,extensions] of Object.entries({
  video:'mkv mp4 webm avi mov m4v mpg mpeg ts wmv',audio:'mp3 wav ogg flac m4a aac opus',
  image:'jpg jpeg png gif webp avif bmp tif tiff',text:'txt md csv json xml yaml yml log ini conf py js css html sh',
  archive:'zip rar 7z tar gz bz2 xz',pdf:'pdf'
 }))if(extensions.split(' ').includes(ext))return type
 return 'file'
}
function fmDuration(seconds){
 if(seconds==null||!Number.isFinite(seconds))return '—'
 const s=Math.max(0,Math.round(seconds))
 return [Math.floor(s/3600),Math.floor(s/60)%60,s%60].map(n=>String(n).padStart(2,'0')).join(':')
}
function fmPermissions(mode){
 if(typeof mode!=='string'||mode.length!==10||!/^[-dlbcps][rwxstST-]{9}$/.test(mode))return mode
 const readable=['Owner','Group','Others'].map((name,i)=>{
  const bits=mode.slice(1+i*3,4+i*3),rights=[]
  if(bits[0]==='r')rights.push('Read')
  if(bits[1]==='w')rights.push('Write')
  if('xst'.includes(bits[2]))rights.push(mode[0]==='d'?'Enter':'Execute')
  return name+': '+(rights.join(', ')||'No access')
 }).join(' · ')
 const special=[]
 if('sS'.includes(mode[3]))special.push('set user ID')
 if('sS'.includes(mode[6]))special.push('set group ID')
 if('tT'.includes(mode[9]))special.push('sticky bit')
 return readable+(special.length?' · Special: '+special.join(', '):'')
}
async function fmStartTransfer(action,sources,destination){
 const response=await fetch('/api/file-manager/transfers',{method:'POST',
  headers:{'Content-Type':'application/json','X-Cink-Request':'1'},body:JSON.stringify({action,sources,destination})})
 const data=await response.json().catch(()=>({}))
 if(!response.ok)throw Error(data.detail||'Could not start transfer.')
 return data.id
}
function fmSpeedChart(p,id){
 const values=p.speed_samples||[],max=Math.max(1,...values)
 const points=values.map((v,i)=>[i*300/Math.max(1,values.length-1),64-v/max*58])
 const line=smoothPath(points)
 const hits=values.map((v,i)=>'<rect x="'+(i*300/values.length)+'" y="0" width="'+(300/values.length)+'" height="70" fill="transparent"><title>'+esc(formatBytes(v)+'/s')+'</title></rect>').join('')
 return '<svg class="fm-speed-chart" viewBox="0 0 300 70" preserveAspectRatio="none" role="img" aria-label="Processing speed over the last 60 seconds"><defs><linearGradient id="fm-fill-'+id+'" x1="0" y1="0" x2="0" y2="1"><stop stop-color="var(--mint)" stop-opacity=".35"/><stop offset="1" stop-color="var(--mint)" stop-opacity=".02"/></linearGradient></defs><path d="M0 6H300 M0 35H300 M0 64H300" stroke="var(--edge)" fill="none" stroke-width="1"/><path d="'+line+' L300 64 L0 64 Z" fill="url(#fm-fill-'+id+')"/><path d="'+line+'" fill="none" stroke="var(--mint)" stroke-width="2" vector-effect="non-scaling-stroke"/>'+hits+'</svg>'
}
function fmActivityCard(p,open){
 const action=p.action==='move'?'Move':'Copy'
 const samples=p.speed_samples||[],recent=samples.slice(-5)
 const speed=recent.reduce((a,b)=>a+b,0)/Math.max(1,Math.min(5,Math.ceil(p.elapsed)))
 const title=p.source_names?.length===1?p.source_names[0].split('/').pop():(p.source_names?.length||0)+' items'
 const status=p.status==='running'?(p.action==='move'?'Moving':'Copying'):p.status==='success'?'Completed':'Failed'
 return '<details class="fm-activity-card" data-transfer-id="'+esc(p.id)+'" '+(open?'open':'')+'><summary><span class="fm-activity-icon">'+(p.action==='move'?fmIcon('cut'):icon('copy'))+'</span><span class="fm-activity-title"><b>'+esc(title)+'</b><small>'+esc(p.status==='running'?p.phase:status)+'</small></span><strong>'+ (p.percent==null?'—':Math.round(p.percent)+'%')+'</strong></summary>'+
  '<div class="fm-activity-body">'+fmTransferBar(p.percent,p.status==='running')+
  '<div class="fm-activity-metrics"><span>Processing speed<b>'+esc(formatBytes(speed))+'/s</b></span><span>Files<b>'+p.files_done+' / '+p.files+'</b></span><span>Total size<b>'+esc(formatBytes(p.bytes_total))+(p.unknown_sizes?' + unknown':'')+'</b></span><span>Elapsed<b>'+fmDuration(p.elapsed)+'</b></span><span>Time remaining<b>'+fmDuration(p.remaining)+'</b></span></div>'+
  fmSpeedChart(p,p.id)+'<div class="fm-chart-label"><small>60 seconds ago</small><small>Now</small></div>'+
  (p.error?'<p class="fm-result-bad">'+esc(p.error)+'</p>':'')+'</div></details>'
}
function fmTransferBar(percent,moving){
 const value=Math.max(0,Math.min(100,percent??0))
 return '<div class="transfer-bar '+(moving?'moving':'')+'" role="progressbar" aria-label="Transfer progress" aria-valuemin="0" aria-valuemax="100" '+(percent==null?'':'aria-valuenow="'+value+'"')+'><span style="width:'+value+'%"></span></div>'
}
function fileManagerPage(){
 return `<article id="file-manager"><header><div><h2>File manager</h2><small>Browse and manage your configured storage.</small></div></header>
 <div class="fm-toolbar"><label>Storage source<select data-fm-source aria-label="Storage source"></select></label>
 <label>Search this folder<input data-fm-search type="search" placeholder="Filter files…" value="${esc(fmState.search)}"></label></div>
 <div class="fm-navigation"><button data-fm-up title="Parent folder" aria-label="Parent folder"><svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20V4m-6 6 6-6 6 6"/></svg></button><div class="fm-crumbs"></div>
 <button data-fm-new>${icon('plus')} New folder</button><button data-fm-upload>${icon('upload')} Upload</button>
 <button data-fm-view title="Switch file view" aria-label="Switch file view">${icon('fileManager')}</button>
 <input data-fm-input type="file" multiple hidden></div><div class="fm-selection"></div><section class="fm-activity" hidden></section>
 <div class="fm-status" role="status"></div><div class="fm-table"></div><small>Drop files here to upload, up to 1 GiB per file.</small></article>`
}
function fmSourceLocation(source,path=''){return {kind:source.kind,id:source.id,path}}
const fmMedia=name=>{
 const ext=name.split('.').pop().toLowerCase()
 if(['jpg','jpeg','png','gif','webp','avif'].includes(ext))return 'img'
 if(['mp3','wav','ogg'].includes(ext))return 'audio'
 if(['mp4','webm'].includes(ext))return 'video'
 return ''
}
async function fmOpenFile(location,item){
 const media=fmMedia(item.name),params=new URLSearchParams(location)
 if(item.name.toLowerCase().endsWith('.pdf')){
  const form=modal(item.name,'<div class="fm-pdf-preview"><iframe title="PDF preview" src="/api/file-manager/preview?'+esc(params.toString())+'"></iframe></div>')
  form.closest('dialog').classList.add('fm-pdf-dialog')
  return
 }
 if(media){
  const src='/api/file-manager/preview?'+params
  const preview=media==='img'?'<img alt="File preview" src="'+esc(src)+'">':
   '<'+media+' controls preload="metadata" src="'+esc(src)+'"></'+media+'>'
  modal(item.name,'<div class="fm-preview">'+preview+'</div>')
  return
 }
 if(['video','audio','image','archive','file'].includes(fmType(item))){
  modal(item.name,`<p>Preview is unavailable for this format.</p><a class="fm-download" href="/api/file-manager/download?${esc(params.toString())}">${icon('download')} Download file</a>`)
  return
 }
 const data=await api('file-manager/text?'+params)
 const form=modal(item.name,`<label class="fm-editor">Text content<textarea name="content" wrap="soft" spellcheck="false"></textarea></label>
 <small>UTF-8 text · Maximum 2 MB</small>`,async({content})=>{
  const result=await api('file-manager/text','PUT',{location,content,revision:data.revision})
  message(result.recovery_file?'Saved. A recovery copy remains at '+result.recovery_file:'File saved.',result.recovery_file?'warning':'success')
 },'Save file')
 form.querySelector('textarea').value=data.content
}
async function fmUploadWithProgress(files,location){
 const d=document.createElement('dialog')
 d.className='app-dialog fm-upload-dialog'
 d.setAttribute('aria-label','Uploading files')
 d.innerHTML='<header><span class="fm-activity-icon">'+icon('upload')+'</span><div><h2>Uploading files</h2><small data-upload-count></small></div></header><div class="fm-upload-body"><b data-upload-name></b><small data-upload-phase role="status"></small><div data-upload-bar>'+fmTransferBar(0,true)+'</div><div class="fm-activity-metrics"><span>Speed<b data-upload-speed>—</b></span><span>File size<b data-upload-size></b></span><span>Elapsed<b data-upload-elapsed></b></span><span>Time remaining<b data-upload-eta>—</b></span></div><div data-upload-chart></div><div class="fm-chart-label"><small>60 seconds ago</small><small>Now</small></div><footer><button type="button" data-upload-cancel>Cancel upload</button></footer></div>'
 d.addEventListener('cancel',e=>e.preventDefault())
 document.body.append(d);d.showModal()
 const q=s=>d.querySelector('[data-upload-'+s+']')
 try{
  for(let index=0;index<files.length;index++){
   const file=files[index],started=performance.now(),samples=Array(60).fill(0)
   const token=Array.from(crypto.getRandomValues(new Uint8Array(16)),n=>n.toString(16).padStart(2,'0')).join('')
   let phase='Sending from browser',sent=0,lastBytes=0,lastSecond=0,server=null,done=false,cancelled=false
   q('cancel').disabled=false
   q('cancel').onclick=async()=>{
    q('cancel').disabled=true
    if(phase==='Sending from browser'){
     cancelled=true
     xhr.abort()
     fetch('/api/file-manager/transfers/'+token+'/cancel',{method:'POST',headers:{'X-Cink-Request':'1'}}).catch(()=>{})
     return
    }
    try{
     const r=await fetch('/api/file-manager/transfers/'+token+'/cancel',{method:'POST',headers:{'X-Cink-Request':'1'}})
     if(!r.ok)throw Error()
     cancelled=true
     phase='Cancelling'
     q('phase').textContent='Cancelling and cleaning up…'
    }catch{if(!done){q('phase').textContent='Upload is finishing or cancellation is unavailable.';q('cancel').disabled=false}}
   }
   let xhr
   q('count').textContent='File '+(index+1)+' of '+files.length
   q('name').textContent=file.name
   q('size').textContent=formatBytes(file.size)
   const draw=()=>{
    const elapsed=(performance.now()-started)/1000,second=Math.floor(elapsed)
    if(second>lastSecond){
     for(let n=0;n<Math.min(60,second-lastSecond);n++){samples.push(n===0?Math.max(0,sent-lastBytes):0);samples.shift()}
     lastBytes=sent;lastSecond=second
    }
    const speed=server?(server.speed_samples||[]).slice(-5).reduce((a,b)=>a+b,0)/Math.max(1,Math.min(5,Math.ceil(server.elapsed))):
      sent/Math.max(.001,elapsed)
    const percent=server?server.percent:(file.size?sent/file.size*100:0)
    q('phase').textContent=phase+' · '+Math.round(percent||0)+'%'
    const bar=q('bar').querySelector('.transfer-bar')
    bar.firstElementChild.style.width=Math.max(0,Math.min(100,percent||0))+'%'
    if(percent!=null)bar.setAttribute('aria-valuenow',percent)
    q('speed').textContent=formatBytes(speed)+'/s'
    q('elapsed').textContent=fmDuration(elapsed)
    q('eta').textContent=fmDuration(server?server.remaining:speed?(file.size-sent)/speed:null)
    q('chart').innerHTML=fmSpeedChart({speed_samples:server?.speed_samples||samples},'upload')
   }
   let polling=false
   const timer=setInterval(async()=>{
    if(!cancelled&&phase!=='Sending from browser'&&!polling){
     polling=true
     try{
      const r=await fetch('/api/file-manager/transfers/'+token)
      if(r.ok){server=await r.json();phase=server.phase}
     }catch{}finally{polling=false}
    }
    if(!done&&!cancelled)draw()
   },500)
   draw()
   try{
    await new Promise((resolve,reject)=>{
     xhr=new XMLHttpRequest()
     xhr.open('POST','/api/file-manager/upload?'+new URLSearchParams({...location,name:file.name,upload_id:token}))
     xhr.setRequestHeader('X-Cink-Request','1')
     xhr.setRequestHeader('Content-Type','application/octet-stream')
     xhr.upload.onprogress=e=>{sent=e.loaded}
     xhr.upload.onload=()=>{sent=file.size;phase='Uploading to storage'}
     xhr.onload=()=>{
      if(cancelled)reject(Error('Upload cancelled.'))
      else if(xhr.status>=200&&xhr.status<300)resolve()
      else{let detail;try{detail=JSON.parse(xhr.responseText).detail}catch{}reject(Error(detail||'Upload failed.'))}
     }
     xhr.onerror=()=>reject(Error('Upload connection failed. Check the network and destination.'))
     xhr.onabort=()=>reject(Error('Upload cancelled.'))
     xhr.send(file)
    })
   }finally{done=true;clearInterval(timer)}
  }
 }finally{d.close();d.remove()}
}
function mountFileManager(){
 const root=$('#file-manager')
 if(!root)return
 const q=s=>root.querySelector(s)
 let previousTransfers=new Map(),activityLoaded=false,activityBusy=false
 async function activity(){
  if(activityBusy||!root.isConnected)return
  activityBusy=true
  try{
   const response=await fetch('/api/file-manager/transfers')
   if(!response.ok)return
   const allTransfers=await response.json(),panel=q('.fm-activity')
   const transfers=allTransfers.filter(t=>t.status!=='success'||!t.finished||Date.now()/1000-t.finished<8)
   const focused=panel.contains(document.activeElement)?document.activeElement.closest('details'):null
   const focusedId=focused?.dataset.transferId||null
   const open=new Map([...panel.querySelectorAll('[data-transfer-id]')].map(el=>[el.dataset.transferId,el.open]))
   const expanded=panel.querySelector('.fm-activity-list')?.open
   const completed=allTransfers.some(t=>previousTransfers.get(t.id)==='running'&&t.status!=='running')
   const newRunning=transfers.some(t=>t.status==='running'&&!previousTransfers.has(t.id))
   previousTransfers=new Map(allTransfers.map(t=>[t.id,t.status]))
   panel.hidden=!transfers.length
   if(!transfers.length)panel.replaceChildren()
   if(transfers.length){
    const running=transfers.filter(t=>t.status==='running').length
    panel.innerHTML='<details class="fm-activity-list" '+((newRunning||(!activityLoaded?!!running:expanded))?'open':'')+'><summary>File transfers <span>'+running+' active</span></summary><div class="fm-activity-cards">'+
     transfers.map(t=>fmActivityCard(t,open.has(t.id)?open.get(t.id):t.status==='running')).join('')+'</div></details>'
    if(focused){
     const target=focusedId?panel.querySelector('[data-transfer-id="'+CSS.escape(focusedId)+'"]'):panel.querySelector('.fm-activity-list')
     target?.querySelector('summary')?.focus({preventScroll:true})
    }
   }
   activityLoaded=true
   if(completed&&!fmState.selected.size&&!document.querySelector('dialog[open]'))await load()
  }catch(err){/* Keep the last known activity visible while reconnecting. */}
  finally{activityBusy=false}
 }
 const activityTimer=setInterval(()=>{
  if(!root.isConnected){clearInterval(activityTimer);return}
  activity()
 },1500)
 activity()
 async function sourcesLoad(){
  try{
   fmState.sources=await api('file-manager/sources')
   const select=q('[data-fm-source]');select.replaceChildren()
   for(const s of fmState.sources){
    const option=document.createElement('option')
    option.value=fmKey(s);option.textContent=s.name+' · '+s.protocol.toUpperCase()+(s.path?' · '+s.path:'')
    option.disabled=!s.available;select.append(option)
   }
   let source=fmState.sources.find(s=>fmState.location&&fmKey(s)===fmKey(fmState.location)&&s.available)
   if(!source){source=fmState.sources.find(s=>s.available);fmState.location=source?fmSourceLocation(source):null}
   if(source)select.value=fmKey(source)
   await load()
  }catch(err){q('.fm-status').textContent=err.message}
 }
 function clipboard(){
  selection()
 }
 function selection(){
  const n=fmState.selected.size,c=fmState.clipboard
  q('.fm-selection').innerHTML=n?`<span><b>${n}</b> selected</span>
   <button data-fm-bulk="copy">${icon('copy')} Copy</button><button data-fm-bulk="move">${fmIcon('cut')} Cut</button>
   <button class="bad" data-fm-bulk="delete">${icon('trash')} Delete</button>
   <button data-fm-deselect title="Clear selection" aria-label="Clear selection">${icon('close')}</button>`:
   c?`<span><b>${c.entries.length}</b> item(s) ${c.action==='move'?'cut':'copied'}</span>
   <button data-fm-paste>${icon('copy')} Paste here</button><button data-fm-clear title="Clear clipboard" aria-label="Clear clipboard">${icon('close')}</button>`:''
  const all=q('[data-fm-select-all]')
  if(all){
   const visible=fmState.items.filter(i=>!i.unsupported&&i.name.toLowerCase().includes(fmState.search.toLowerCase()))
   const count=visible.filter(i=>fmState.selected.has(i.name)).length
   all.checked=!!visible.length&&count===visible.length
   all.indeterminate=count>0&&count<visible.length
   all.disabled=!visible.length
  }
 }
 function table(){
  const query=fmState.search.toLowerCase(),items=fmState.items.filter(i=>i.name.toLowerCase().includes(query))
  q('.fm-table').classList.toggle('fm-grid',fmState.view==='grid')
  q('.fm-table').innerHTML=items.length?`<div class="fm-table-head"><span class="fm-heading-name"><input type="checkbox" data-fm-select-all aria-label="Select all items"> Name</span><span>Size</span><span>Modified</span><span>Actions</span></div>
  ${items.map(i=>`<div class="fm-row">
   <div class="fm-name"><input type="checkbox" class="fm-select" data-fm-select="${esc(i.name)}" aria-label="Select ${esc(i.name)}" ${fmState.selected.has(i.name)?'checked':''} ${i.unsupported?'disabled':''}><span class="fm-type fm-type-${fmType(i)}" title="${fmType(i)}">${fmIcon(fmType(i))}</span>
    <button class="link" data-fm-open="${esc(i.name)}" ${i.unsupported?'disabled':''}>${esc(i.name)}</button></div>
   <small>${i.is_directory?'Folder':i.size==null?'—':formatBytes(i.size)}</small>
   <small>${i.modified?esc(stamp(i.modified)):'—'}</small>
   <div class="fm-actions"><details class="fm-menu"><summary aria-label="Actions for ${esc(i.name)}" title="Actions">${fmIcon('more')}</summary><div class="fm-menu-items">
   ${!i.is_directory&&!i.unsupported?`<a href="/api/file-manager/download?${esc(new URLSearchParams({...fmState.location,path:fmPath(fmState.location.path,i.name)}).toString())}">${icon('download')} Download</a>`:''}
   ${[['copy',icon('copy'),'Copy'],['cut',fmIcon('cut'),'Cut'],['rename',icon('edit'),'Rename'],['info',icon('info'),'Properties'],['delete',icon('trash'),'Delete']].map(([a,k,l])=>`<button class="${a==='delete'?'bad':''}" data-fm-action="${a}" data-name="${esc(i.name)}" ${i.unsupported?'disabled':''}>${k} ${l}</button>`).join('')}</div></details></div>
  </div>`).join('')}`:'<p class="fm-empty">No files or folders to show.</p>'
  selection()
 }
 async function load(){
  const seq=++fmState.sequence,loc=fmState.location
  if(!root.isConnected)return
  clipboard()
  fmState.selected.clear();selection()
  for(const b of root.querySelectorAll('[data-fm-up],[data-fm-new],[data-fm-upload]'))b.disabled=!loc
  if(!loc){q('.fm-status').textContent='No available storage sources.';q('.fm-table').replaceChildren();return}
  q('[data-fm-up]').disabled=!loc.path
  const parts=loc.path.split('/').filter(Boolean),source=fmState.sources.find(s=>fmKey(s)===fmKey(loc))
  q('.fm-crumbs').innerHTML=[source?.name||loc.id,...parts].map((n,i)=>`<button data-fm-crumb="${i}">${esc(n)}</button>`).join('<span>/</span>')
  q('.fm-status').textContent='Loading folder…';q('.fm-table').replaceChildren()
  try{
   const result=await api('file-manager/list?'+new URLSearchParams(loc))
   if(seq!==fmState.sequence||!root.isConnected)return
   fmState.items=result.items
   q('.fm-status').textContent=result.items.length+' items'
   table()
  }catch(err){if(seq===fmState.sequence&&root.isConnected)q('.fm-status').textContent=err.message}
 }
 async function perform(action,source,destination,name,confirm=false){
  await api('file-manager/action','POST',{action,source,destination,name:name||'',confirm})
  message('File operation completed.')
  await load()
 }
 root.onclick=async e=>{
  const b=e.target.closest('button')
  if(!b||!root.contains(b))return
  const loc=fmState.location
  try{
   if(b.hasAttribute('data-fm-clear')){fmState.clipboard=null;clipboard();return}
   if(!loc)return
   if(b.hasAttribute('data-fm-view')){fmState.view=fmState.view==='list'?'grid':'list';table();return}
   if(b.hasAttribute('data-fm-deselect')){fmState.selected.clear();table();return}
   if(b.hasAttribute('data-fm-bulk')){
    const action=b.dataset.fmBulk,entries=[...fmState.selected].map(n=>({...loc,path:fmPath(loc.path,n)}))
    if(action==='delete'){
     if(!await confirmApp('Delete selected items',`Permanently delete ${entries.length} selected items and their contents?`))return
     try{
      for(const source of entries)await api('file-manager/action','POST',{action:'delete',source,confirm:true})
      message('Selected items deleted.')
     }finally{await load()}
    }else{
     fmState.clipboard={action,entries};fmState.selected.clear();clipboard();table()
    }
    return
   }
   if(b.hasAttribute('data-fm-crumb')){loc.path=loc.path.split('/').filter(Boolean).slice(0,Number(b.dataset.fmCrumb)).join('/');await load();return}
   if(b.hasAttribute('data-fm-up')){loc.path=loc.path.split('/').slice(0,-1).join('/');await load();return}
   if(b.hasAttribute('data-fm-open')){
    const i=fmState.items.find(i=>i.name===b.dataset.fmOpen)
    if(i?.is_directory){loc.path=fmPath(loc.path,i.name);await load()}
    else if(i)await fmOpenFile({...loc,path:fmPath(loc.path,i.name)},i)
    return
   }
   if(b.hasAttribute('data-fm-new')){
    modal('New folder',field('Folder name','name','','required'),async({name},form)=>{
     await api('file-manager/action','POST',{action:'mkdir',source:{...loc},name})
     form.closest('dialog').close()
     message('Folder created.');await load()
    },'Create');return
   }
   if(b.hasAttribute('data-fm-upload')){q('[data-fm-input]').click();return}
   if(b.hasAttribute('data-fm-paste')){
    const c=fmState.clipboard
    if(c){
     try{
      await fmStartTransfer(c.action,c.entries,{...loc})
      fmState.clipboard=null;clipboard();message('Transfer started. View File transfers for progress.')
      await activity()
     }catch(err){message(err.message,'error')}
    }return
   }
   const action=b.dataset.fmAction,i=fmState.items.find(i=>i.name===b.dataset.name)
   if(!action||!i)return
   b.closest('details').open=false
   const source={...loc,path:fmPath(loc.path,i.name)}
   if(action==='copy'||action==='cut'){
    fmState.clipboard={action:action==='cut'?'move':'copy',entries:[source]};clipboard();return
   }
   if(action==='rename'){
    b.closest('details').open=false
    modal('Rename item',field('New name','name',i.name,'required'),async({name},form)=>{
     await api('file-manager/action','POST',{action:'rename',source,name})
     form.closest('dialog').close();message('Item renamed.');await load()
    },'Rename');return
   }
   if(action==='delete'){
    if(await confirmApp('Delete item',`Permanently delete ${i.name}${i.is_directory?' and its contents':''}?`))
     await perform('delete',source,null,'',true)
    return
   }
   if(action==='info'){
    b.closest('details').open=false
    const finish=beginWait(350)
    let p
    try{p=await api('file-manager/properties?'+new URLSearchParams(source))}
    finally{await finish()}
    if(!root.isConnected)return
    const rows=[['Type',p.is_directory?'Folder':fmType(i)],['Location',source.id+'/'+p.path],
     ['Size',p.is_directory?'—':formatBytes(p.size)],['Modified',p.modified?stamp(p.modified):'Unavailable'],
     ['Created',p.created?stamp(p.created):null],['Accessed',p.accessed?stamp(p.accessed):null],
     ['Permissions',fmPermissions(p.permissions)],['Owner ID',p.owner_id],['Group ID',p.group_id],
     ['Files in folder',p.child_files],['Folders in folder',p.child_folders]]
    modal(i.name,`<dl class="fm-properties">${rows.filter(([,v])=>v!=null).map(([k,v])=>`<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join('')}</dl>`)
   }
  }catch(err){message(err.message,err.message==='Upload cancelled.'?'warning':'error')}
 }
 async function uploadFiles(files){
  if(!files.length||!fmState.location)return
  if(files.some(f=>f.size>1024**3)){message('Uploads are limited to 1 GiB per file.','error');return}
  const location={...fmState.location}
  try{
   await fmUploadWithProgress(files,location)
   message('Files uploaded.')
  }catch(err){message(err.message,'error')}
  finally{await load()}
 }
 root.ondragover=e=>{if(e.dataTransfer?.types.includes('Files')){e.preventDefault();root.classList.add('fm-dragging')}}
 root.ondragleave=e=>{if(!root.contains(e.relatedTarget))root.classList.remove('fm-dragging')}
 root.ondrop=async e=>{
  e.preventDefault();root.classList.remove('fm-dragging')
  await uploadFiles([...e.dataTransfer.files])
 }
 root.onchange=async e=>{
  if(e.target.matches('[data-fm-select],[data-fm-select-all]')){
   if(e.target.matches('[data-fm-select-all]')){
    for(const i of fmState.items.filter(i=>!i.unsupported&&i.name.toLowerCase().includes(fmState.search.toLowerCase())))
     if(e.target.checked)fmState.selected.add(i.name);else fmState.selected.delete(i.name)
    for(const input of root.querySelectorAll('[data-fm-select]'))input.checked=fmState.selected.has(input.dataset.fmSelect)
   }else{
    const n=e.target.dataset.fmSelect
    if(e.target.checked)fmState.selected.add(n);else fmState.selected.delete(n)
   }
   selection();return
  }
  if(e.target.matches('[data-fm-source]')){
   const s=fmState.sources.find(s=>fmKey(s)===e.target.value)
   if(s){fmState.location=fmSourceLocation(s);fmState.search='';q('[data-fm-search]').value='';await load()}
  }
  if(e.target.matches('[data-fm-input]')){
   const files=[...e.target.files];e.target.value=''
   await uploadFiles(files)
  }
 }
 root.oninput=e=>{if(e.target.matches('[data-fm-search]')){fmState.search=e.target.value;table()}}
 sourcesLoad()
}
