// Local-only screenshot fixture. Serves the real UI with fictional API responses.
import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'

const root=path.resolve('app/static')
const output=path.resolve('docs/screenshots')
const edge=process.env.EDGE_PATH || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'
const now=Math.floor(Date.now()/1000)
const jobs=[
 {id:'demo1',name:'Media library',source_type:'connection',source_connection:'source1',source_path:'/Library',dest_mount:'media',dest_path:'Library',enabled:true,cron:'0 2 * * *',interval:0},
 {id:'demo2',name:'Document archive',source_type:'local',source_mount:'downloads',source_path:'Documents',dest_mount:'media',dest_path:'Archive',enabled:true,cron:'0 8 * * mon',interval:0},
 {id:'demo3',name:'Weekly downloads',source_type:'connection',source_connection:'source1',source_path:'/Downloads',dest_mount:'downloads',dest_path:'Weekly',enabled:false,cron:'0 4 * * sun',interval:0}
]
const sources=[{id:'source1',name:'Home storage',protocol:'sftp',host:'storage.example.com',port:22,path:'/',username:'demo'}]
const mounts=[{id:'media',path:'/mnt/media',available:true},{id:'downloads',path:'/mnt/downloads',available:true}]
const runs=Array.from({length:12},(_,i)=>({id:'run'+i,job_id:jobs[i%3].id,start:now-1800-i*7200,end:now-1700-i*7200,status:i===5?'error':i===8?'analyzed':'success',summary:JSON.stringify({downloaded:12+i,skipped:3,errors:0,conflicts:0}),logs:'Demo run completed.'}))
const totals={success:24,error:2,analyzed:3,cancelled:1,interrupted:0}
const buckets=Array.from({length:8},(_,i)=>({label:String(i*3).padStart(2,'0')+':00',success:[2,3,2,5,3,4,3,2][i],error:i===3?1:0,analyzed:i%3===0?1:0,cancelled:0,interrupted:0}))
const fixtures={
 'auth/session':{authenticated:true,username:'demo',must_change:false},
 jobs,connections:sources,mounts,runs,directories:[],
 status:{active:[],progress:{},timezone:'UTC',sample_time:now,traffic:Array.from({length:60},(_,i)=>Math.round(250000+180000*Math.sin(i/5)+60000*Math.cos(i/2)))},
 dashboard:{buckets,totals,files:246,skipped:31,recent:runs.slice(0,5)},
 settings:{timezone:'UTC',version:'1.0.4',clock_hours:'24',clock_date:'short',idle_minutes:30,notifications:{}},
 'settings/details':{version:'1.0.4',schema_version:8,records:{jobs:3,runs:12,connections:1,directories:0},disk:{used:12000000000,total:64000000000}},
 'settings/resources':{scope:'process',cpu_percent:2.4,cpu_cores:4,memory_bytes:110100480,memory_limit:1073741824,network_received_per_second:420000,network_sent_per_second:28000,network_scope:'host',uptime_seconds:7200,platform:'Linux',architecture:'ARM64',python:'3.12'},
 'settings/usage':{bytes:12000000000,files:1246,runs:30},logs:[],
 changelog:{version:'1.0.4',releases:[],unread:false}
}
function browserFixture(){
 const original=window.fetch.bind(window)
 window.fetch=async (url,options)=>{
  if(typeof url!=='string'||!url.startsWith('/api/'))return original(url,options)
  const route=url.slice(5).split('?')[0]
  return new Response(JSON.stringify(window.__fixtures[route]??{}),{status:200,headers:{'Content-Type':'application/json'}})
 }
 document.addEventListener('DOMContentLoaded',()=>{
  const page=new URLSearchParams(location.search).get('view')
  if(page&&page!=='dashboard')setTimeout(()=>{
   const index={jobs:1,directories:2,sources:3,settings:4}[page]
   if(index!=null)document.querySelector('[data-do="page '+index+'"]')?.click()
   document.activeElement?.blur()
   if(page==='settings')setTimeout(()=>{
    document.querySelector('[data-setting="5"]')?.click()
    document.activeElement?.blur()
   },800)
  },1200)
 })
}
const server=http.createServer((req,res)=>{
 const url=new URL(req.url,'http://127.0.0.1')
 const name=url.pathname==='/'?'index.html':url.pathname.replace(/^\/static\//,'')
 const file=path.resolve(root,name)
 if(!file.startsWith(root+path.sep)||!fs.existsSync(file)){res.writeHead(404);res.end();return}
 const type={'.html':'text/html','.js':'text/javascript','.css':'text/css','.svg':'image/svg+xml'}[path.extname(file)]||'application/octet-stream'
 let content=fs.readFileSync(file)
 if(name==='index.html')content=content.toString().replace('<head>','<head><script>window.__fixtures='+JSON.stringify(fixtures)+';('+browserFixture.toString()+')()</script>')
 res.writeHead(200,{'Content-Type':type});res.end(content)
})
fs.mkdirSync(output,{recursive:true})
await new Promise(resolve=>server.listen(18765,'127.0.0.1',resolve))
const profile=fs.mkdtempSync(path.join(os.tmpdir(),'cink-demo-'))
try{
 for(const view of ['dashboard','jobs','sources','settings']){
  await promisify(execFile)(edge,[
   '--headless','--disable-gpu','--no-first-run','--no-default-browser-check',
   '--user-data-dir='+profile,'--window-size=1440,1000','--hide-scrollbars',
   '--virtual-time-budget=5000','--screenshot='+path.join(output,view+'.png'),
   'http://127.0.0.1:18765/?view='+view
  ],{windowsHide:true,timeout:45000})
  console.log('Captured '+view)
 }
}finally{server.close();fs.rmSync(profile,{recursive:true,force:true})}
