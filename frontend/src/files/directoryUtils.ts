export function directoryPath(value:string){
 const path=value.trim().replace(/^\/+|\/+$/g,"");
 if(path.includes(String.fromCharCode(92))||path.split("/").some(p=>p==="."||p===".."))throw Error("Choose a path inside the source root.");
 return path;
}
export function directoryPayload(name:string,source:string,path:string){
 const trimmed=name.trim();
 if(!trimmed)throw Error("Enter a directory name.");
 const separator=source.indexOf(":"),kind=source.slice(0,separator),id=source.slice(separator+1);
 if(!id||!["local","remote"].includes(kind))throw Error("Choose a storage source.");
 return {name:trimmed,path:directoryPath(path),mount:kind==="local"?id:null,connection_id:kind==="remote"?id:null};
}
