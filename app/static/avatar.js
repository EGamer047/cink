/* Deterministic, locally generated profile icons and normalized image uploads. */
function avatarMarkup(avatar,username='Owner'){
 if(avatar?.png&&/^[A-Za-z0-9+/=]+$/.test(avatar.png))
  return `<img class="profile-avatar" src="data:image/png;base64,${avatar.png}" alt="">`
 const seed=avatar?.seed||username
 let h=2166136261
 for(const c of seed){h^=c.charCodeAt(0);h=Math.imul(h,16777619)>>>0}
 const hue=h%360
 let state=h||1, cells=''
 for(let y=0;y<5;y++)for(let x=0;x<3;x++){
  state^=state<<13;state^=state>>>17;state^=state<<5
  if((state>>>0)%2)for(const col of (x===2?[x]:[x,4-x]))
   cells+=`<rect x="${14+col*20}" y="${14+y*20}" width="18" height="18" rx="3"/>`
 }
 return `<svg class="profile-avatar" viewBox="0 0 128 128" aria-hidden="true"><rect width="128" height="128" rx="24" fill="hsl(${hue} 35% 20%)"/><g fill="hsl(${hue} 72% 70%)">${cells}</g></svg>`
}
async function saveAvatar(action,image=''){
 const result=await api('settings/avatar','PUT',{action,image})
 settingsData.avatar=result.avatar
 updateProfile()
 const preview=document.querySelector('#avatar-preview')
 if(preview)preview.innerHTML=avatarMarkup(result.avatar,authState?.username)
 message('Profile image saved.')
}
document.addEventListener('click',async e=>{
 const b=e.target.closest('[data-avatar-action]')
 if(!b)return
 try{await saveAvatar(b.dataset.avatarAction)}catch(err){message(err.message,'error')}
})
document.addEventListener('change',async e=>{
 if(!e.target.matches('#avatar-upload'))return
 const file=e.target.files[0]
 if(!file)return
 try{
  if(!file.type.startsWith('image/')||file.size>5*1024*1024)throw Error('Choose an image under 5 MiB.')
  const bitmap=await createImageBitmap(file)
  const canvas=document.createElement('canvas');canvas.width=canvas.height=128
  const side=Math.min(bitmap.width,bitmap.height)
  canvas.getContext('2d').drawImage(bitmap,(bitmap.width-side)/2,(bitmap.height-side)/2,side,side,0,0,128,128)
  bitmap.close()
  await saveAvatar('upload',canvas.toDataURL('image/png').split(',')[1])
 }catch(err){message(err.message,'error')}
 finally{e.target.value=''}
})
