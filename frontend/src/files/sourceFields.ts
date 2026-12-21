export const sourcePorts:Record<string,number>={sftp:22,ftp:21,ftps:21,webdav:443,smb:445};
export function defaultPort(protocol:string,host:string){
 return protocol==="sftp"&&host.trim().toLowerCase()==="sftp.seedr.cc"?2222:sourcePorts[protocol];
}
export function sourcePath(protocol:string,share:string,path:string){
 if(protocol!=="smb")return path;
 if(!share.trim()||[String.fromCharCode(92),"/",":"].some(c=>share.includes(c)))throw Error("Enter a single SMB share name.");
 return "/"+[share.trim(),...path.split("/").filter(Boolean)].join("/");
}
