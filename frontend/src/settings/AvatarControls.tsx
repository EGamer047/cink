import {waitForOperation} from "../files/sourceRequest";
import {notify} from "../notifications";
import { Box, Button } from "@chakra-ui/react";
import { apiRequest } from "../api";
type Avatar={png?:string;seed?:string}|null;
export function ProfileAvatar({avatar,username}:{avatar:Avatar;username?:string}){
 if(avatar?.png&&/^[A-Za-z0-9+/=]+$/.test(avatar.png))return <img className="profile-avatar" alt="" src={"data:image/png;base64,"+avatar.png}/>;
 const seed=avatar?.seed||username||"Owner";
 let h=2166136261;
 for(const c of seed){h^=c.charCodeAt(0);h=Math.imul(h,16777619)>>>0}
 let state=h||1;
 const cells:React.ReactNode[]=[];
 for(let y=0;y<5;y++)for(let x=0;x<3;x++){
  state^=state<<13;state^=state>>>17;state^=state<<5;
  if((state>>>0)%2)for(const col of x===2?[x]:[x,4-x])cells.push(<rect key={col+"-"+y} x={14+col*20} y={14+y*20} width="18" height="18" rx="3"/>)
 }
 return <svg className="profile-avatar" viewBox="0 0 128 128" aria-hidden="true"><rect width="128" height="128" rx="24" fill={"hsl("+(h%360)+" 35% 20%)"}/><g fill={"hsl("+(h%360)+" 72% 70%)"}>{cells}</g></svg>
}
export function AvatarControls({avatar,username,onSaved}:{avatar:Avatar;username?:string;onSaved:()=>void}) {
 async function save(action:string,image="") {
  try{await waitForOperation(()=>apiRequest("settings/avatar","PUT",{action,image}));notify("Profile image saved.");window.dispatchEvent(new Event("cink-profile-change"));onSaved()}catch(e){notify((e as Error).message,"error")}
 }
 async function upload(file:File) {
  try {
   if(!file.type.startsWith("image/")||file.size>5*1024*1024)throw Error("Choose an image under 5 MiB.");
   const bitmap=await createImageBitmap(file),canvas=document.createElement("canvas");canvas.width=canvas.height=128;
   const side=Math.min(bitmap.width,bitmap.height);
   canvas.getContext("2d")?.drawImage(bitmap,(bitmap.width-side)/2,(bitmap.height-side)/2,side,side,0,0,128,128);
   bitmap.close();await save("upload",canvas.toDataURL("image/png").split(",")[1]);
  }catch(e){notify((e as Error).message,"error")}
 }
 return <Box className="box avatar-settings">
 <div className="avatar-preview"><ProfileAvatar avatar={avatar} username={username}/></div>
 <div><h3>Profile image</h3>
 <div className="avatar-actions"><Button variant="outline" onClick={()=>void save("generate")}>Generate icon</Button>
 <label className="upload-avatar">Upload image <input aria-label="Upload image" type="file" accept="image/*" onChange={e=>{const f=e.target.files?.[0];if(f)void upload(f);e.target.value=""}}/></label>
 <Button variant="outline" onClick={()=>void save("reset")}>Reset</Button></div><p className="info-note">Use a generated icon or upload your own image.</p></div></Box>;
}
