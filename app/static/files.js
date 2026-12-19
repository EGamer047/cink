let clipboard
const join=(p,n)=>[p,n].filter(Boolean).join('/')
function remoteBrowser(connection,path='',pick,loader){
 const f=modal('Browse remote folders',`
 <div class="remote-browser">
 <div class="file-head"><button type="button" class="up" aria-label="Parent folder">↑</button><div class="remote-crumbs"></div></div>
 <div class="remote-heading"><b>Folders</b><small class="remote-count"></small></div>
 <div class="file-list"></div></div>
 ${pick?'<div class="file-foot"><button type="button" class="primary choose">Use this folder</button></div>':''}`)
 const q=s=>f.querySelector(s)
 let sequence=0
 async function load(next){
  const current=++sequence
  path=next
  const crumbs=q('.remote-crumbs')
  crumbs.replaceChildren()
  const parts=path.split('/').filter(Boolean)
  for(let i=0;i<=parts.length;i++){
   if(i)crumbs.append(document.createTextNode(' / '))
   const b=document.createElement('button')
   b.type='button';b.className='crumb';b.textContent=i?parts[i-1]:'Root'
   b.onclick=()=>load(parts.slice(0,i).join('/'));crumbs.append(b)
  }
  q('.up').disabled=!path
  if(pick)q('.choose').disabled=true
  const list=q('.file-list')
  q('.remote-count').textContent=''
  list.textContent='Loading…'
  try{
   const result=loader?await loader(path):await api('connections/'+connection+'/files?'+new URLSearchParams({path}))
   if(current!==sequence)return
   list.replaceChildren()
   const folders=result.items.filter(i=>i.is_directory)
   q('.remote-count').textContent=folders.length+' folders'
   if(!folders.length)list.textContent='This folder has no subfolders.'
   for(const item of folders){
    const button=document.createElement('button')
    button.type='button'
    button.className='remote-folder'
    button.innerHTML=icon('folder')+'<span></span>'+icon('arrow')
    button.querySelector('span').textContent=item.name
    button.onclick=()=>load(join(path,item.name))
    list.append(button)
   }
   if(pick)q('.choose').disabled=false
  }catch(err){
   if(current!==sequence)return
   list.replaceChildren()
   const error=document.createElement('p');error.textContent=err.message
   const retry=document.createElement('button');retry.type='button';retry.textContent='Retry folder';retry.onclick=()=>load(path)
   list.append(error,retry)
  }
 }
 q('.up').onclick=()=>load(path.split('/').slice(0,-1).join('/'))
 if(pick)q('.choose').onclick=()=>{pick(path);f.closest('dialog').close()}
 load(path.replace(/^\/+|\/+$/g,''))
}
function browser(mount,path='',pick){
 let selected,seq=0
 const f=modal(pick?'Choose folder':'File manager',`
 <label>Mounted storage<select ${pick?'disabled':''}>${mounts.filter(m=>m.available).map(m=>option(m.id,m.id)).join('')}</select></label>
 <div class="file-head"><button type="button" class="up" aria-label="Parent folder">↑</button><div class="crumbs"></div><button type="button" class="new" title="New folder">${icon('plus')}<span>New folder</span></button></div>
 <div class="file-list" tabindex="-1"></div><div class="tools row"></div>
 <div class="file-foot"><span class="paste"></span>${pick?'<button type="button" class="primary choose">Use this folder</button>':''}</div>`)
 const q=s=>f.querySelector(s), select=q('select')
 f.classList.add('file-browser')
 select.value=mount
 select.onchange=()=>{mount=select.value;load('')}
 q('.up').onclick=()=>load(path.split('/').slice(0,-1).join('/'))
 if(pick)q('.choose').onclick=()=>{pick(path);f.closest('dialog').close()}
 const dest=()=>({destination_mount:mount,destination_path:path})
 const src=i=>({source_mount:mount,source_path:join(path,i.name)})
 function edit(item){
 const payload=item?src(item):{source_mount:mount,...dest()}
 modal(item?'Rename item':'New folder',field('Name','name',item?.name||'','required'),async({name})=>{
 if(!name.trim()||/[\\/]/.test(name)||['.','..'].includes(name))throw Error('Enter a single name.')
 await api('files/'+(item?'rename':'mkdir'),'POST',{...payload,name})
 await load(item?path:join(path,name))
 },item?'Rename':'Create')
 }
 q('.new').onclick=()=>edit()
 function button(label,fn,cls=''){
 const b=document.createElement('button')
 b.type='button';b.textContent=label;b.className=cls
 b.onclick=async()=>{try{await fn()}catch(e){q('[role=alert]').textContent=e.message}}
 return b
 }
 function actions(i){
 selected=i
 const el=q('.tools')
 el.replaceChildren()
 const name=document.createElement('b');name.textContent=i.name;el.append(name)
 for(const op of ['copy','move'])el.append(button(op,()=>{clipboard={...src(i),op,name:i.name};paste()}))
 el.append(button('Rename',()=>edit(i)))
 el.append(button('Properties',async()=>{
 const p=await api('properties?'+new URLSearchParams({mount,path:src(i).source_path}))
 modal(p.name,`<p>${esc(p.type)} · ${p.size.toLocaleString()} bytes</p><p>Modified ${stamp(p.modified)}</p>`)
 }))
 el.append(button('Delete',async()=>{
 if(!await confirmApp('Delete item',`Permanently delete ${i.name}${i.is_directory?' and all its contents':''}?`))return
 await api('files/delete','POST',{...src(i),confirm:true});await load(path)
 },'bad'))
 }
 function paste(){
 const el=q('.paste');el.replaceChildren()
 if(!clipboard||pick)return
 const item=clipboard
 el.append(button('Paste · '+item.name,async()=>{
 if(item.source_mount===mount&&(path+'/').startsWith(item.source_path+'/'))throw Error('Choose another destination.')
 if(item.op==='move'&&!await confirmApp('Move item','Move '+item.name+' here?'))return
 await api('files/'+item.op,'POST',{source_mount:item.source_mount,source_path:item.source_path,...dest()})
 clipboard=null;await load(path)
 }))
 }
 async function load(next){
 const id=++seq;path=next;selected=null
 q('.tools').replaceChildren();q('.file-list').textContent='Loading…'
 q('.new').disabled=true;if(pick)q('.choose').disabled=true
 q('.up').disabled=!path
 const crumbs=q('.crumbs');crumbs.replaceChildren()
 let parts=path.split('/').filter(Boolean)
 for(let i=0;i<=parts.length;i++){
 if(i)crumbs.append(document.createTextNode(' / '))
 crumbs.append(button(i?parts[i-1]:mount,()=>load(parts.slice(0,i).join('/')),'crumb'))
 }
 try{
 const result=await api('files?'+new URLSearchParams({mount,path}))
 if(id!==seq)return
 const list=q('.file-list');list.replaceChildren()
 const items=result.items.filter(i=>!pick||i.is_directory)
 if(!items.length)list.textContent='This folder is empty.'
 for(const i of items){
 const row=document.createElement('div');row.className='file-entry'
 const label=button(i.name,()=>i.is_directory?load(join(path,i.name)):actions(i),'file-label')
 label.prepend(document.createTextNode(i.is_directory?'📁  ':'▤  '))
 label.disabled=i.is_symlink
 row.append(label)
 if(!pick&&!i.is_symlink)row.append(button('•••',()=>actions(i),'more'))
 list.append(row)
 }
 q('.new').disabled=false;if(pick)q('.choose').disabled=false
 paste()
 }catch(e){if(id===seq)q('.file-list').textContent=e.message}
 }
 load(path)
}
