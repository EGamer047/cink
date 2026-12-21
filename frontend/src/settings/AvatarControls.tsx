import { useState } from "react";
import { Button, Stack, Text } from "@chakra-ui/react";
import { apiRequest } from "../api";
type Avatar={png?:string;seed?:string}|null;
export function AvatarControls({avatar,onSaved}:{avatar:Avatar;onSaved:()=>void}) {
 const [message,setMessage]=useState("");
 async function save(action:string,image="") {
  try{await apiRequest("settings/avatar","PUT",{action,image});setMessage("Profile image saved.");onSaved()}catch(e){setMessage((e as Error).message)}
 }
 async function upload(file:File) {
  try {
   if(!file.type.startsWith("image/")||file.size>5*1024*1024)throw Error("Choose an image under 5 MiB.");
   const bitmap=await createImageBitmap(file),canvas=document.createElement("canvas");canvas.width=canvas.height=128;
   const side=Math.min(bitmap.width,bitmap.height);
   canvas.getContext("2d")?.drawImage(bitmap,(bitmap.width-side)/2,(bitmap.height-side)/2,side,side,0,0,128,128);
   bitmap.close();await save("upload",canvas.toDataURL("image/png").split(",")[1]);
  }catch(e){setMessage((e as Error).message)}
 }
 return <Stack gap="2">{avatar?.png&&<img alt="Profile image" width="64" height="64" src={"data:image/png;base64,"+avatar.png}/>}
 <Text fontWeight="bold">Profile image</Text>
 <Button variant="outline" onClick={()=>void save("generate")}>Generate icon</Button>
 <label>Upload image <input type="file" accept="image/*" onChange={e=>{const f=e.target.files?.[0];if(f)void upload(f);e.target.value=""}}/></label>
 <Button variant="outline" onClick={()=>void save("reset")}>Reset image</Button>
 {message&&<Text role="status">{message}</Text>}</Stack>;
}
