import { sourceRequest as apiRequest } from "./sourceRequest";
export async function prepareSource<T extends {protocol:string;host:string;port?:number|null}>(source:T,approve:(message:string)=>boolean|Promise<boolean>=(message)=>window.confirm(message)):Promise<T> {
 if(source.protocol!=="sftp")return source;
 const host=source.host.trim().toLowerCase();
 const port=Number(source.port)||(host==="sftp.seedr.cc"?2222:22);
 const result=await apiRequest<{approved:boolean;fingerprint:string;previous:string|null}>("ssh/inspect","POST",{host,port});
 if(!result.approved) {
  const warning=result.previous?"The saved SSH fingerprint has changed. ":"";
  if(!await approve(warning+"Verify this fingerprint with your server administrator before approving "+host+":"+port+" · "+result.fingerprint))throw Error("SSH host key approval cancelled.");
  await apiRequest("ssh/approve","POST",{host,port,fingerprint:result.fingerprint,previous:result.previous});
 }
 return {...source,port};
}



export async function testSavedSource(id:string,source:{protocol:string;host:string;port?:number|null},approve:(message:string)=>boolean|Promise<boolean>){
 await prepareSource(source,approve);
 return apiRequest<{file_read:boolean}>("connections/"+encodeURIComponent(id)+"/test","POST");
}
