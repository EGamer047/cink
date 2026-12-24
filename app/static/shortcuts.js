(function(){
 const defaults={dashboard:'g d',sync:'g o',directories:'g r',sources:'g s',files:'g f',settings:'g ,',users:'g u',search:'v k',shortcuts:'?',sidebar:'v s',new_job:'n',upload:'u',new_folder:'f',refresh:'r'};
 const actions=[
  ['dashboard','Go to Dashboard','Navigation'],['sync','Go to Sync operations','Navigation'],['directories','Go to Directories','Navigation'],['sources','Go to Sync sources','Navigation'],['files','Go to File manager','Navigation'],['settings','Go to Settings','Navigation'],['users','Go to User management','Navigation'],
  ['new_job','Add new sync job','Sync Operations'],['upload','Upload file','File Manager'],['new_folder','Create new folder','File Manager'],
  ['search','Global search','General'],['shortcuts','Open shortcut help','General'],['sidebar','Toggle sidebar','General'],['refresh','Refresh current page','General']
 ];
 const glyphs={tools:'M5 12h.01M12 12h.01M19 12h.01',search:'M17 10a7 7 0 1 1-14 0 7 7 0 0 1 14 0m-2 5 6 6',help:'M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20M9 8a3 3 0 1 1 5 3c-2 1-2 2-2 4m0 3h.1',keys:'M2 6h20v12H2zM5 9h1m3 0h1m3 0h1m3 0h2M5 12h14M8 15h8',down:'M6 9l6 6 6-6'};
 const svg=k=>'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="'+(k==='tools'?'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z':(glyphs[k]||paths[k]))+'"/></svg>';
 let bindings={...defaults},loaded=false,menu,trigger,sequence='',timer,sessionVersion=0,extra=[];
 const mobile=()=>matchMedia('(max-width:600px)').matches;
 const allowed=id=>{
  const a=extra.find(x=>x.id===id);
  if(a?.admin&&authState?.role!=='admin')return false;
  if(a&&['recovery','conflicts'].includes(id))return false;
  if(a&&authState?.role==='general'&&['directories','sources'].includes(a.route))return false;
  return authState?.role==='admin'||(!['users','directories','sources'].includes(id)||(authState?.role==='network'&&id!=='users'));
 };
 function publishHelper(){
  window.dispatchEvent(new CustomEvent('cink-shortcut-helper-bindings',{detail:actions.filter(([id])=>{
   const a=extra.find(x=>x.id===id);
   return !id.startsWith("form_")&&allowed(id)&&(!a?.context||a.route===routePages[page]);
  }).map(([id,label])=>({id,label,binding:bindings[id]}))}));
 }
 function closeMenu(focus=false){if(!menu)return;menu.hidden=true;trigger.setAttribute('aria-expanded','false');if(focus)trigger.focus()}
 function modifierTaps(){
  const names={Control:'Ctrl',Alt:'Alt',Shift:'Shift',Meta:'Meta'},pending=new Set();
  return {down(e){if(e.repeat)return;if(names[e.key])pending.add(e.key);else pending.clear()},
   up(e){const k=pending.has(e.key)?names[e.key]:'';pending.delete(e.key);return k||''},reset(){pending.clear()}};
 }
 function heldCombinations(){
  const held=new Map();
  return {down(e){
   const k=key(e),code=e.code||e.key;
   const prefix=[...held.entries()].filter(([c])=>c!==code).map(([,v])=>v);
   const combo=k&&!k.includes('+')&&prefix.length===1?prefix[0].toUpperCase()+'+'+k.toUpperCase():k;
   if(k&&!k.includes('+')&&!e.repeat)held.set(code,k);
   return combo;
  },up(e){held.delete(e.code||e.key)},reset(){held.clear()}};
 }
 function key(e){
  if(['Control','Alt','Shift','Meta','AltGraph','Dead','Unidentified'].includes(e.key))return '';
  let k=e.key==='\\'?'Backslash':e.key===' '?'Space':e.key==='+'?'Plus':e.key;
  const mods=[e.ctrlKey&&'Ctrl',e.altKey&&'Alt',e.shiftKey&&'Shift',e.metaKey&&'Meta'].filter(Boolean);
  if(e.shiftKey&&/^Digit[0-9]$/.test(e.code||''))k=e.code.slice(-1);
  if(mods.length===1&&mods[0]==='Shift'&&k.length===1&&!/[a-z0-9]/i.test(k))return k;
  k=k.length===1?(mods.length?k.toUpperCase():k.toLowerCase()):k;
  return [...mods,k].join('+');
 }
 function conflict(map){
  const pairs=Object.entries(map).filter(([,v])=>v);
  for(let i=0;i<pairs.length;i++)for(let j=i+1;j<pairs.length;j++){
   const [a,x]=pairs[i],[b,y]=pairs[j];
   const equivalent=v=>v.split(' ').map(k=>k.length===1?k.toUpperCase():k).join('+');
   if(equivalent(x)===equivalent(y)||x.startsWith(y+' ')||y.startsWith(x+' '))return 'Shortcut conflict between '+actions.find(v=>v[0]===a)?.[1]+' and '+actions.find(v=>v[0]===b)?.[1]+'.';
  }
  return '';
 }
 async function load(){
  const version=++sessionVersion;loaded=false;bindings={...defaults};
  try{const r=await api('preferences/shortcuts');if(version===sessionVersion&&signedIn){
   if(r.defaults&&r.actions&&!extra.length){
    extra=r.actions;Object.assign(defaults,r.defaults);
    actions.push(...extra.map(a=>[a.id,a.label,a.group]));
   }
   bindings=r.shortcuts;loaded=true;publishHelper();updateHint();window.dispatchEvent(new CustomEvent('cink-form-bindings',{detail:bindings}));
  }}catch{}
 }
 function navigate(id){
  const index=routePages.indexOf(id);if(index<0||!allowed(id))return;
  setRoute(index,id==='settings'&&authState?.role!=='admin'?1:null);restoreRoute();
  $('main h1')?.focus();
 }
 function run(id){
  closeMenu();
  const a=extra.find(x=>x.id===id);
  if(a){
   if(a.context&&routePages[page]!==a.route){message('Open the relevant workspace area and focus an item first.','error');return}
   if(a.target?.startsWith('job-')){
    const row=document.activeElement?.closest('[data-job-shortcut-id]'),job=jobs.find(j=>j.id===row?.dataset.jobShortcutId);
    if(!job){message('Focus a sync job first.','error');return}
    details(job);
    const key=a.target.slice(4),action=key==='edit'?'job':key;
    if(key!=='details'){
     const d=document.querySelector('dialog[open] .detail-actions');
     const b=[...d?.querySelectorAll('[data-do]')||[]].find(x=>x.dataset.do===action+' '+job.id);
     if(b)b.focus();
     else if(key==='log'){const h=d?.parentElement.querySelectorAll('h2');if(h?.length){h[h.length-1].tabIndex=-1;h[h.length-1].focus()}}
     else message('This action is unavailable for the focused job.','error');
    }
    return;
   }
   if(['file-rename','file-info','file-select-all','file-clear'].includes(a.target)){
    if(a.target==='file-select-all'){
     const all=$('[data-fm-select-all]');if(all&&!all.checked)all.click();return;
    }
    if(a.target==='file-clear'){$('[data-fm-deselect]')?.click();return}
    if(fmState.selected.size!==1){message('Select one file or folder first.','error');return}
    const name=[...fmState.selected][0],kind=a.target==='file-rename'?'rename':'info';
    const b=[...document.querySelectorAll('[data-fm-action]')].find(x=>x.dataset.fmAction===kind&&x.dataset.name===name);
    if(b&&!b.disabled)b.click();else message('This action is unavailable here.','error');
    return;
   }
   if(a.route){
    const index=routePages.indexOf(a.route);
    if(index<0)return;
    if(a.hash){setRoute(index,routeSections.indexOf(a.hash));restoreRoute();return}
    if(page!==index)navigate(a.route);
   }
   if(a.target){
    const selectors={
     'dashboard-today':'[data-do="range 0"]','dashboard-week':'[data-do="range 1"]',
     'add-directory':'#action [data-do="directory"]','add-source':'#action [data-do="source"]',
     'add-user':'[data-do="user-create"]','file-view':'[data-fm-view]','file-parent':'[data-fm-up]',
     'file-filter':'[data-fm-search]','file-copy':'[data-fm-bulk="copy"]','file-cut':'[data-fm-bulk="move"]',
     'file-paste':'[data-fm-paste]','file-delete':'[data-fm-bulk="delete"]',
     notifications:'#notification-button',tutorial:'.legacy-tools-menu [data-shortcut-tutorial]',
     'theme-switch':'#theme'
    };
    const selector=selectors[a.target];
    if(!selector){message('This action is unavailable in the legacy interface.','error');return}
    let tries=0;const attempt=()=>{const el=$(selector);if(el&&!el.disabled){if(a.focus)el.focus();else el.click()}
     else if(++tries<50)setTimeout(attempt,100);else message('This action is unavailable here.','error')};attempt();
   }
   return;
  }
  if(routePages.includes(id)){navigate(id);return}
  if(id==='search')searchDialog();
  else if(id==='shortcuts')configDialog();
  else if(id==='sidebar')$('#menu').click();
  else if(id==='refresh')void refresh();
  else if(id==='new_job'&&page===1)$('#action [data-do="job"]')?.click();
  else if(id==='upload'&&page===5)$('[data-fm-upload]:not(:disabled)')?.click();
  else if(id==='new_folder'&&page===5)$('[data-fm-new]:not(:disabled)')?.click();
 }
 function updateHint(){}
 function dialog(title,content){
  const d=document.createElement('dialog');d.className='app-dialog legacy-shortcut-dialog';d.setAttribute('aria-label',title);
  d.innerHTML='<header><h2>'+esc(title)+'</h2><button type="button" aria-label="Close dialog">'+icon('close')+'</button></header>'+content;
  const prev=document.activeElement;document.body.append(d);
  d.querySelector('header button').onclick=()=>d.close();
  d.addEventListener('close',()=>{d.remove();if(prev?.isConnected)prev.focus()},{once:true});d.showModal();return d;
 }
 function configDialog(){
  if(mobile())return;
  if(!loaded){message('Shortcut preferences could not be loaded. Please try again.','error');void load();return}
  let draft={...bindings},group='All',query='',editing='',capture='';
  const d=dialog('Keyboard shortcuts','<div class="legacy-shortcut-body"><p>View and customize keyboard shortcuts for Cink</p><input type="search" aria-label="Search shortcuts" placeholder="Search shortcuts…"><div class="legacy-shortcut-tabs"></div><div class="legacy-shortcut-workspace"><div class="legacy-shortcut-list"></div><div class="legacy-shortcut-editor" role="region" aria-label="Shortcut editor"></div></div><footer><small>Changes are saved to your account.</small><button type="button" data-reset>Reset to default</button><button type="button" class="primary" data-save>Save shortcuts</button></footer></div>');
  const body=d.querySelector('.legacy-shortcut-body'),tabs=body.querySelector('.legacy-shortcut-tabs'),list=body.querySelector('.legacy-shortcut-list'),editor=body.querySelector('.legacy-shortcut-editor'),save=body.querySelector('[data-save]');
  let err;
  const groups=['All','Navigation','Sync Operations','File Manager','General','Dashboard','Settings','Workspace actions','Forms'];
  function draw(){
   tabs.innerHTML=groups.map(g=>'<button type="button" aria-pressed="'+(group===g)+'" data-group="'+esc(g)+'">'+esc(g)+'</button>').join('');
   const visible=actions.filter(([id,label,g])=>allowed(id)&&(group==='All'||group===g)&&(label+' '+g+' '+draft[id]).toLowerCase().includes(query.toLowerCase()));
   list.innerHTML=groups.slice(1).map(g=>{
    const rows=visible.filter(a=>a[2]===g);if(!rows.length)return '';
    return '<section><h3>'+esc(g==='Navigation'?'Global / Navigation':g)+'</h3>'+rows.map(([id,label])=>
     '<div class="legacy-shortcut-row"><span>'+esc(label)+'</span><div class="legacy-keycaps">'+caps(draft[id])+'</div><button type="button" data-edit="'+id+'" aria-pressed="'+(editing===id)+'" aria-label="Edit '+esc(label)+'">'+icon('edit')+' Edit</button></div>').join('')+'</section>';
   }).join('')||'<p>No shortcuts found.</p>';
   const selected=actions.find(a=>a[0]===editing);
   editor.innerHTML=selected?'<h3>Edit shortcut</h3><p><b>'+esc(selected[1])+'</b></p><small>Current shortcut</small><div class="legacy-keycaps">'+caps(draft[editing])+'</div><label for="legacy-capture">New shortcut</label><input id="legacy-capture" readonly data-capture placeholder="Press keys here" value="'+esc(capture)+'"><p>Hold the keys together to record one combination. A new combination replaces the previous one. Press Backspace to clear, or Enter to apply.</p><p role="alert"></p><div class="legacy-editor-actions"><button type="button" class="primary" data-apply>Apply</button><button type="button" data-clear>Clear</button><button type="button" data-cancel>Cancel</button></div>':'<h3>Shortcut editor</h3><p>Select Edit beside any action to change its shortcut. Hold the keys together to record one combination.</p><p role="alert"></p>';
   err=editor.querySelector('[role=alert]');
   save.disabled=!!editing;
   editor.querySelector('[data-capture]')?.focus();
  }
  function caps(value){const steps=value.split(' ');const display=steps.length>1&&steps.every(k=>k.length===1)?[steps.join('+')]:steps;return value?display.map((s,i)=>(i?' <small>then</small> ':'')+s.split('+').map(k=>'<kbd>'+esc(k.length===1?k.toUpperCase():k)+'</kbd>').join(' <small>+</small> ')).join(''):'Unassigned'}
  function finish(clear=false){
   const next={...draft,[editing]:clear?'':capture};const issue=conflict(next);
   if(issue||(!clear&&!capture)){err.textContent=issue||'Press a key combination or choose Clear.';return}
   draft=next;editing='';capture='';err.textContent='';draw();
  }
  body.querySelector('input[type=search]').oninput=e=>{query=e.target.value;editing='';err.textContent='';draw()};
  body.addEventListener('click',async e=>{
   const b=e.target.closest('button');if(!b)return;
   if(b.dataset.group){group=b.dataset.group;editing='';err.textContent='';draw()}
   else if(b.dataset.edit){editing=b.dataset.edit;capture='';err.textContent='';draw()}
   else if(b.hasAttribute('data-apply'))finish();
   else if(b.hasAttribute('data-clear'))finish(true);
   else if(b.hasAttribute('data-cancel')){editing='';err.textContent='';draw()}
   else if(b.hasAttribute('data-reset')){draft={...defaults};editing='';err.textContent='';draw()}
   else if(b===save){
    const issue=conflict(draft);if(issue){err.textContent=issue;return}
    save.disabled=true;try{const r=await api('preferences/shortcuts','PUT',{shortcuts:draft});bindings=r.shortcuts;publishHelper();updateHint();window.dispatchEvent(new CustomEvent('cink-form-bindings',{detail:bindings}));d.close()}catch(ex){err.textContent=ex.message;save.disabled=false}
   }
  });
  const captureTaps=heldCombinations();
  editor.addEventListener('keydown',e=>{
   if(!e.target.matches('[data-capture]')||e.key==='Tab')return;
   e.preventDefault();e.stopPropagation();
   if(e.key==='Escape'){editing='';err.textContent='';draw();return}
   if(e.key==='Enter'){finish();return}
   if(e.key==='Backspace'){capture='';e.target.value='';return}
   const k=captureTaps.down(e);if(k){capture=k;e.target.value=capture;err.textContent=''}
  });
  editor.addEventListener('keyup',e=>{
   captureTaps.up(e);
  });
  editor.addEventListener('focusout',()=>captureTaps.reset());draw();
 }
 function searchDialog(){
  const d=dialog('Search workspace','<div class="legacy-shortcut-body"><label>Search jobs, directories, sources and runs<input type="search" placeholder="Enter at least two characters"></label><div data-results role="status">Enter a name or run status.</div></div>');
  const input=d.querySelector('input'),results=d.querySelector('[data-results]');let delay,request=0;
  input.oninput=()=>{clearTimeout(delay);const n=++request,q=input.value.trim();results.textContent=q.length<2?'Enter a name or run status.':'Searching…';if(q.length<2)return;
   delay=setTimeout(async()=>{try{const rows=await api('operations/search?q='+encodeURIComponent(q));if(n!==request||!d.open)return;
    results.replaceChildren();for(const r of rows){
     const id=r.kind==='job'||r.kind==='run'?'sync':r.kind==='directory'?'directories':'sources';if(!allowed(id))continue;
     const b=document.createElement('button');b.type='button';b.textContent=r.title+(r.status?' · '+r.status:'');b.onclick=async()=>{
      d.close();navigate(id);
      try{
       if(r.kind==='job'){const job=(await api('jobs')).find(j=>j.id===r.id);if(job)details(job)}
       else if(r.kind==='run')showRun(await api('runs/'+encodeURIComponent(r.id)));
       else{
        const action=r.kind==='directory'?'edit-directory '+dirs.findIndex(x=>x.id===r.id):'edit-source '+r.id;
        const target=[...document.querySelectorAll('[data-do]')].find(x=>x.dataset.do===action);
        target?.focus();target?.scrollIntoView({block:'center'});
       }
      }catch(ex){message(ex.message,'error')}
     };results.append(b);
    }if(!results.children.length)results.textContent='No results found.';
   }catch(ex){if(n===request)results.textContent=ex.message}},250);
  };input.focus();d.addEventListener('close',()=>clearTimeout(delay),{once:true});
 }
 function help(){
  const descriptions=['Dashboard summarizes sync activity and schedules.','Sync operations lets you create and review sync jobs.','Directories saves reusable folder paths.','Sync sources manages remote connections.','Settings contains your profile and appearance preferences.','File manager browses available storage.'];
  const d=dialog('Guided help','<div class="legacy-shortcut-body"><h3>Workspace navigation</h3><p>'+esc(descriptions[page]||'Manage users and their access.')+'</p><p>Use the navigation sidebar or press ? to view your configured keyboard shortcuts.</p><button type="button" data-help-shortcuts>Keyboard shortcuts</button></div>');
  d.querySelector('[data-help-shortcuts]').onclick=()=>{d.close();configDialog()};
 }
 function setup(){
  const header=$('main > header'),notice=$('#notification-button'),theme=$('#theme'),profile=$('#profile-button'),logout=$('#logout-button');
  if(!header||!notice)return;
  const wrap=document.createElement('div');wrap.className='legacy-header-tools';
  wrap.innerHTML='<button type="button" class="legacy-tools-trigger" aria-label="Workspace tools" aria-expanded="false" aria-controls="legacy-tools-menu">'+svg('tools')+'</button><div id="legacy-tools-menu" class="legacy-tools-menu" hidden></div>';
  header.insertBefore(wrap,$('#action'));header.insertBefore(notice,wrap);menu=wrap.querySelector('.legacy-tools-menu');trigger=wrap.querySelector('button');
  function item(label,k,fn){const b=document.createElement('button');b.type='button';b.innerHTML=svg(k)+'<span>'+esc(label)+'</span>';b.onclick=()=>{closeMenu(true);fn()};return b}
  const search=item('Global search','search',searchDialog);
  const tutorial=item('Tutorial & onboarding','help',help);tutorial.dataset.shortcutTutorial='';
  menu.append(search,tutorial);theme.hidden=true;theme.style.display="none";
  notice.addEventListener('click',()=>closeMenu());
  const divider=document.createElement('div');divider.className='legacy-tools-divider';menu.append(divider);
  const config=item('Configure shortcuts','keys',configDialog);config.classList.add('legacy-config-action');menu.append(config,profile,logout);
  // Existing controls retain their handlers and updated labels.
  for(const [b,label] of [[notice,'Notifications'],[theme,'Switch theme'],[profile,'User profile'],[logout,'Sign out']]){
   const add=()=>{if(!b.querySelector('.legacy-tool-label')){const span=document.createElement('span');span.className='legacy-tool-label';span.textContent=label;b.append(span)}};
   add();new MutationObserver(add).observe(b,{childList:true});
   if(b!==notice)b.addEventListener('click',()=>closeMenu(true));
  }
  trigger.onclick=()=>{if(!menu.hidden)closeMenu(true);else{menu.hidden=false;trigger.setAttribute('aria-expanded','true');search.focus()}};
  document.addEventListener('pointerdown',e=>{if(!wrap.contains(e.target)&&!e.target.closest('.notice-menu'))closeMenu()});
  document.addEventListener('keydown',e=>{
   if(!menu.hidden&&e.key==='Escape'&&!noticeMenu){closeMenu(true);return}
   const tabs=e.target.closest('.settings-tabs');
   const list=!menu.hidden&&menu.contains(e.target)?[...menu.querySelectorAll(':scope > button')].filter(b=>b.offsetParent&&!b.disabled):tabs?[...tabs.querySelectorAll('button:not(:disabled)')]:e.target.closest('nav')?[...$('nav').querySelectorAll('button:not(:disabled)')]:[];
   if(list.length&&['ArrowDown','ArrowUp','ArrowLeft','ArrowRight','Home','End'].includes(e.key)){
    const i=list.indexOf(document.activeElement);if(i<0)return;e.preventDefault();
    const next=e.key==='Home'?0:e.key==='End'?list.length-1:(i+(['ArrowDown','ArrowRight'].includes(e.key)?1:-1)+list.length)%list.length;list[next].focus();
   }
  });
  updateHint();
 }
 const playbackTaps=modifierTaps();
 const playbackHeld=heldCombinations();
 function playback(e,tap=''){
  if(!signedIn||!loaded||mobile()||e.repeat||e.isComposing||e.defaultPrevented||document.querySelector('dialog[open]'))return;
  if(e.target.closest('input,textarea,select,[contenteditable=true]')){
   const k=tap||key(e),search=bindings.search;
   if(!k)return;
   if(search&&/^(Ctrl|Alt|Shift|Meta) /.test(search)){
    const candidate=sequence?sequence+' '+k:k;
    if(search===candidate||search.startsWith(candidate+' ')){
     clearTimeout(timer);sequence='';
     if(search===candidate){e.preventDefault();searchDialog()}
     else{sequence=candidate;timer=setTimeout(()=>sequence='',1000)}
     return;
    }
   }
   if((search.includes('+')&&k===search)||(['Ctrl+K','v k'].includes(search)&&['Ctrl+K','Meta+K','Ctrl+Shift+K','Meta+Shift+K'].includes(k))){e.preventDefault();searchDialog()}
   sequence='';return;
  }
  const k=tap||key(e);if(!k)return;
  const entries=Object.entries(bindings).filter(([id,v])=>v&&!id.startsWith('form_')&&allowed(id)&&(id==='new_job'?page===1:id==='upload'||id==='new_folder'?page===5:true));
  const match=s=>entries.filter(([,v])=>v===s||v.startsWith(s+' '));
  let candidate=sequence?sequence+' '+k:k,found=match(candidate);
  if(!found.length&&sequence){sequence='';candidate=k;found=match(k)}
  if(!found.length&&!sequence&&['Ctrl+K','v k'].includes(bindings.search)&&['Ctrl+K','Meta+K','Ctrl+Shift+K','Meta+Shift+K'].includes(k)){candidate=bindings.search;found=match(candidate)}
  if(!found.length){sequence='';clearTimeout(timer);return}
  e.preventDefault();clearTimeout(timer);
  const exact=found.find(([,v])=>v===candidate);
  if(exact){sequence='';run(exact[0])}else{sequence=candidate;timer=setTimeout(()=>sequence='',1000)}
 }
 document.addEventListener('keydown',e=>{
  playbackTaps.down(e);
  const combo=playbackHeld.down(e);
  const steps=combo.split('+').map(k=>k.length===1?k.toLowerCase():k).join(' ');
  if(combo!==key(e)&&Object.values(bindings).includes(combo)){playback(e,combo);return}
  if(combo!==key(e)&&Object.values(bindings).includes(steps)){
   sequence='';clearTimeout(timer);playback(e,steps);return;
  }
  playback(e);
 });
 document.addEventListener('keyup',e=>{playbackHeld.up(e);const k=playbackTaps.up(e);if(k)playback(e,k)});
 window.addEventListener('blur',()=>{playbackTaps.reset();playbackHeld.reset();sequence='';clearTimeout(timer)});
 window.addEventListener('cink-legacy-route',()=>{if(loaded)publishHelper()});
 window.addEventListener('cink-legacy-session',()=>{void load()});
 window.addEventListener('cink-legacy-lock',()=>{sessionVersion++;loaded=false;bindings={...defaults};window.dispatchEvent(new CustomEvent('cink-shortcut-helper-bindings',{detail:[]}));closeMenu()});
 setup();
 if(signedIn)void load();
})();
