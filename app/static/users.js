const userRoleLabels={general:'General user',network:'Network user',admin:'Admin user'}
const userRoleDescriptions={general:'Can run syncs and manage files. Settings access is limited to their own profile.',network:'Includes general access and can add directories and sync sources.',admin:'Full access to all areas, settings and user management.'}
const userPermissions={general:['Dashboard','Sync operations','File manager','Own profile'],network:['Dashboard','Sync operations','File manager','Own profile','Add directories','Add sync sources'],admin:['All application areas','Settings','User management']}
const userPaths={user:'M9 7a4 4 0 1 0 0 .01M2 21v-2a7 7 0 0 1 14 0v2m2-15a4 4 0 0 1 0 8m1 2a6 6 0 0 1 3 5',shield:'M12 22s-8-4-8-11V5l8-3 8 3v6c0 7-8 11-8 11Zm-4-10 3 3 5-6',clock:'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18Zm0 4v5l3 2',alert:'m12 3 10 18H2Zm0 6v5m0 3h.01',lock:'M5 10h14v11H5Zm3 0V7a4 4 0 0 1 8 0v3',edit:'m4 20 4-1 12-12-3-3L5 16Z',key:'M8 3a5 5 0 1 0 0 10 5 5 0 0 0 0-10Zm4 9 9 9m-5-5 3-3',trash:'M3 6h18M9 6V3h6v3M6 6l1 15h10l1-15',plus:'M12 5v14M5 12h14'}
function userIcon(n){return '<svg class="users-icon" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="'+userPaths[n]+'"/></svg>'}
function userBadge(t,c='muted'){return '<span class="users-badge '+(['general','network','admin'].includes(c)?'role-':'')+c+'">'+esc(t)+'</span>'}
function userRoleInfo(r){return '<div class="users-role-info"><strong>'+userIcon('shield')+'Role permissions</strong><p>'+esc(userRoleDescriptions[r])+'</p><div class="users-badges">'+userPermissions[r].map(p=>userBadge(p,r)).join('')+'</div></div>'}
let managedUsers=[],usersLoading=false,usersError=''
function guardUserRoute(){
 const role=authState?.role
 if(!role||role==='admin')return
 const section=location.hash.slice(1).split('/')[1]
 if(page===6||(role==='general'&&[2,3].includes(page))||(page===4&&section&&!['profile','security','theme'].includes(section))){
  setRoute(0)
 }
}
function applyUserNavigation(){
 const role=authState?.role
 const nav=$('nav')
 nav.querySelectorAll('[data-do="page 6"]').forEach(el=>el.remove())
 for(const i of [2,3]){const el=nav.querySelector('[data-do="page '+i+'"]');if(el)el.hidden=role==='general'}
 if(role==='admin'){
  const b=document.createElement('button');b.dataset.do='page 6';b.title='User management';b.setAttribute('aria-label',b.title)
  b.className='nav-subitem';b.innerHTML='<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9"><circle cx="9" cy="7" r="4"/><path d="M2 21v-2a7 7 0 0 1 14 0v2m1-10a5 5 0 0 1 5 5v3"/></svg><span class="nav-label">User management</span>'
  nav.append(b)
 }
 if(role!=='admin'&&page===6)setRoute(4,1)
}
async function loadManagedUsers(){
 if(usersLoading)return
 usersLoading=true
 try{managedUsers=(await api('users')).users;usersError=''}catch(e){usersError=e.message}
 finally{usersLoading=false;if(page===6)render()}
}
function refreshManagedUsers(){
 if(page===6&&authState?.role==='admin')void loadManagedUsers()
}
window.addEventListener('focus',refreshManagedUsers)
document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible')refreshManagedUsers()})
document.addEventListener('click',e=>{if(e.target.closest('[data-users-refresh]'))refreshManagedUsers()})
function usersPage(){
 if(authState?.role!=='admin')return '<p>Access denied.</p>'
 if(!usersLoading&&!managedUsers.length&&!usersError)queueMicrotask(loadManagedUsers)
 return '<section class="users-page"><header><div><h2>User management</h2><p>Manage accounts, access and sign-in security.</p></div><div class="users-actions"><button class="users-button" data-users-refresh>Refresh</button><button class="primary users-button" data-do="user-create">'+userIcon('plus')+'Add user</button></div></header>'+
 (usersError?'<p role="alert">'+esc(usersError)+'</p>':'')+(usersLoading?'<p>Loading users…</p>':'')+'<div class="users-list">'+
 managedUsers.map(u=>'<article><header><span class="users-avatar">'+avatarMarkup(u.avatar,u.username)+'</span><div><h3>'+esc(u.username)+'</h3><div class="users-badges">'+userBadge(userRoleLabels[u.role],u.role)+userBadge(u.enabled?'Enabled':'Disabled',u.enabled?'good':'muted')+'</div></div></header>'+
 '<dl>'+[['clock','Last login',u.last_login?formatAppDate(new Date(u.last_login*1000)):'Never'],['alert','Failed password attempts',u.failed_attempts],['shield','MFA',userBadge(u.mfa_enabled?'Configured':u.force_mfa?'Required':'Not configured',u.mfa_enabled?'good':u.force_mfa?'warn':'muted')],['lock','Password change',userBadge(u.must_change?'Required':'Not required',u.must_change?'warn':'muted')]].map(([i,l,v])=>'<div><dt>'+userIcon(i)+l+'</dt><dd>'+v+'</dd></div>').join('')+'</dl><div class="users-actions">'+
 [['edit','Edit access','edit'],['password','Reset password','key'],['mfa','Reset MFA','shield'],['delete','Delete','trash']].filter(([a])=>(a!=='mfa'||u.mfa_enabled)&&(a!=='delete'||(u.id!==1&&u.username!==authState?.username))).map(([a,l,i])=>'<button class="users-button '+(a==='delete'?'danger':'')+'" data-do="user-'+a+' '+u.id+'">'+userIcon(i)+l+'</button>').join('')+'</div></article>').join('')+'</div></section>'
}
document.addEventListener('click',e=>{
 const b=e.target.closest('[data-do^="user-"]');if(!b)return
 e.preventDefault()
 const [action,id]=b.dataset.do.split(' '),kind=action.slice(5),u=managedUsers.find(x=>String(x.id)===id)
 const role=u?.role||'general'
 const roles='<label>Role<select name="role">'+Object.entries(userRoleLabels).map(([k,v])=>'<option value="'+k+'" '+(role===k?'selected':'')+'>'+v+'</option>').join('')+'</select></label><div class="user-role-details">'+userRoleInfo(role)+'</div>'
 const minimum=kind==='password'?6:12
 const secret='<label>New password<input name="password" type="password" minlength="'+minimum+'" required autocomplete="new-password"></label><label>Confirm new password<input name="confirm" type="password" minlength="'+minimum+'" required autocomplete="new-password"></label><div class="password-strength" role="status"><div class="strength-track"><span></span></div><small>Password strength · Enter a password</small><small class="users-match"></small></div>'
 const force=u?.mfa_enabled?'':'<label class="users-check"><input type="checkbox" name="force_mfa" '+(u?.force_mfa?'checked':'')+'> Require MFA setup at next sign-in</label>'
 const html=kind==='create'?'<label>Username<input name="username" required pattern="[A-Za-z0-9_.-]{3,64}" maxlength="64"></label>'+roles+force+secret:kind==='edit'?roles+'<label class="users-check"><input type="checkbox" name="enabled" '+(u?.enabled?'checked':'')+'> Account enabled</label>'+force:kind==='password'?secret:'<p>'+esc(kind==='mfa'?'Reset MFA for '+u?.username+'? Their authenticator and recovery codes will be removed.':'Delete '+u?.username+'? This cannot be undone.')+'</p>'
 const f=modal(({create:'Add user',edit:'Edit user access',password:'Reset user password',mfa:'Reset user MFA',delete:'Delete user'})[kind],html,async d=>{
  if(d.password!==d.confirm)throw Error('Passwords do not match.')
  const payload=kind==='create'?{username:d.username,password:d.password,role:d.role,force_mfa:!!d.force_mfa}:kind==='edit'?{role:d.role,enabled:!!d.enabled,force_mfa:!!d.force_mfa}:kind==='password'?{password:d.password}:{}
  await api('users'+(id?'/'+id:'')+(kind==='password'?'/password':kind==='mfa'?'/mfa/reset':''),kind==='edit'?'PATCH':kind==='delete'?'DELETE':'POST',payload)
  await loadManagedUsers();message('User management changes saved.')
 })
 f.classList.add('users-form')
 const updateStrength=()=>{
  if(!f.elements.password)return
  const v=f.elements.password.value
  const score=Number(v.length>=8)+Number(v.length>=12)+Number(/[a-z]/.test(v)&&/[A-Z]/.test(v))+Number(/\d/.test(v)&&/[^a-zA-Z0-9]/.test(v))
  const track=f.querySelector('.strength-track span')
  track.style.width=score*25+'%';track.style.background=score>=3?'var(--mint)':score>=2?'var(--gold)':'var(--red)'
  f.querySelector('.password-strength small').textContent='Password strength · '+(!v?'Enter a password':score>=3?'Good':score>=2?'Fair':'Weak')
  const confirm=f.elements.confirm.value
  f.querySelector('.users-match').textContent=confirm?(v===confirm?'Passwords match':'Passwords do not match'):''
 }
 f.elements.password?.addEventListener('input',updateStrength)
 f.elements.confirm?.addEventListener('input',updateStrength)
 f.querySelector('[name=role]')?.addEventListener('change',ev=>{f.querySelector('.user-role-details').innerHTML=userRoleInfo(ev.target.value)})
})

