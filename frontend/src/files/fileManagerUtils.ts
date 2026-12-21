export const join=(p:string,n:string)=>[p,n].filter(Boolean).join("/");
export const writable=(l:{kind:string;id:string;path:string}|null,sources:{kind:string;id:string;available:boolean;writable?:boolean}[])=>!!l&&sources.some(s=>s.kind===l.kind&&s.id===l.id&&s.available&&s.writable!==false);
export function bytes(n:number|null){
 if(n==null)return "—";
 if(n<1024)return Math.round(n)+" B";
 const units=["KiB","MiB","GiB","TiB"];
 let value=n/1024,index=0;
 while(value>=1024&&index<units.length-1){value/=1024;index++}
 return value.toFixed(1)+" "+units[index];
}
export const fileType=(i:{name:string;is_directory:boolean})=>{
 if(i.is_directory)return "folder";
 const ext=i.name.split(".").pop()?.toLowerCase()||"";
 for(const [k,v] of Object.entries({video:"mkv mp4 webm avi mov m4v mpg mpeg ts wmv",audio:"mp3 wav ogg flac m4a aac opus",image:"jpg jpeg png gif webp avif bmp tif tiff",text:"txt md csv json xml yaml yml log ini conf py js css html sh",archive:"zip rar 7z tar gz bz2 xz",pdf:"pdf"}))if(v.split(" ").includes(ext))return k;
 return "file";
};
export function duration(value:unknown){if(value==null||!Number.isFinite(Number(value)))return "—";const s=Math.max(0,Math.round(Number(value)));return [Math.floor(s/3600),Math.floor(s/60)%60,s%60].map(n=>String(n).padStart(2,"0")).join(":")}


export function normalizeSources<T>(value:unknown):T[]{
 const data=value&&typeof value==="object"?value as {sources?:unknown;local?:unknown;remote?:unknown}:{};
 const records:unknown[]=Array.isArray(value)?value:Array.isArray(data.sources)?data.sources:[
  ...(Array.isArray(data.local)?data.local.filter(Boolean).map(s=>({...s,kind:"local"})):[]),
  ...(Array.isArray(data.remote)?data.remote.filter(Boolean).map(s=>({...s,kind:"remote"})):[])
 ];
 return records.filter((s):s is Record<string,unknown>=>!!s&&typeof s==="object"&&typeof (s as Record<string,unknown>).id==="string").map(s=>{
  const kind=s.kind==="remote"?"remote":"local";
  return {...s,kind,name:typeof s.name==="string"&&s.name?s.name:s.id,
   protocol:typeof s.protocol==="string"&&s.protocol?s.protocol:kind==="local"?"local":"remote",
   available:typeof s.available==="boolean"?s.available:true,path:typeof s.path==="string"?s.path:""} as T;
 });
}


type FileLocation={kind:"local"|"remote";id:string;path:string};
export function transferPayload(action:"copy"|"move",sources:FileLocation[],destination:FileLocation){
 return {action,sources:sources.map(s=>({kind:s.kind,id:s.id,path:s.path})),destination:{kind:destination.kind,id:destination.id,path:destination.path}};
}
export function uploadParameters(location:FileLocation,name:string,uploadId:string){
 return new URLSearchParams({...location,name,upload_id:uploadId});
}

export function normalizeTransfer(value:Record<string,unknown>){
 const status=value.status==="completed"?"success":value.status==="failed"?"error":String(value.status||"running");
 return {...value,status,source_names:Array.isArray(value.source_names)?value.source_names.filter((n):n is string=>typeof n==="string"):[],
  speed_samples:Array.isArray(value.speed_samples)?value.speed_samples.filter((n):n is number=>typeof n==="number"&&Number.isFinite(n)):[],
  finished:value.finished??(status==="running"?null:Date.now()/1000)};
}
