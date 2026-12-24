// Isolated visual evidence for the template and backup UI review.
import {spawn} from "node:child_process";
import {mkdtemp,mkdir,writeFile} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join,resolve} from "node:path";
import {createServer} from "node:net";
import {randomBytes} from "node:crypto";
import {cleanupIsolatedRun,closeIsolatedBrowser} from "../tests/isolated_process_cleanup.mjs";

const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const root=await mkdtemp(join(tmpdir(),"cink-parity-"));
const media=join(root,"media"), evidence=resolve(".ui-audit/template-review");
await mkdir(join(media,"source"),{recursive:true});
await mkdir(join(media,"destination"),{recursive:true});
await mkdir(evidence,{recursive:true});
const port=await new Promise(r=>{const s=createServer().listen(0,"127.0.0.1",()=>{const p=s.address().port;s.close(()=>r(p))})});
const base="http://127.0.0.1:"+port;
const server=spawn(process.env.CINK_TEST_PYTHON||"python",["-m","uvicorn","app.main:app","--host","127.0.0.1","--port",String(port)],{
 env:{...process.env,APP_DATA_DIR:join(root,"data"),SYNC_MOUNTS:media,CINK_BACKUP_DIR:join(root,"backups"),CREDENTIAL_KEY:randomBytes(32).toString("base64url")+"=",CINK_UI:"react",CINK_UI_PAGES:"all"},
 windowsHide:true,stdio:"ignore"});
const edge=spawn(process.env.CINK_TEST_EDGE||"C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",[
 "--headless=new","--disable-gpu","--no-first-run","--remote-debugging-port=0","--user-data-dir="+join(root,"edge"),"about:blank"
],{windowsHide:true,stdio:"ignore"});
let ws;
async function until(fn){for(let i=0;i<150;i++){try{const v=await fn();if(v)return v}catch{}await sleep(200)}throw Error("Timed out")}
try{
 await until(async()=>(await fetch(base+"/health")).ok);
 const debug=await until(async()=> (await import("node:fs/promises")).readFile(join(root,"edge","DevToolsActivePort"),"utf8"));
 const debugBase="http://127.0.0.1:"+debug.split("\n")[0];
 const tab=await (await fetch(debugBase+"/json/new?about:blank",{method:"PUT"})).json();
 ws=new WebSocket(tab.webSocketDebuggerUrl);
 await new Promise((r,j)=>{ws.onopen=r;ws.onerror=j});
 let id=0;const pending=new Map();
 ws.onmessage=e=>{const m=JSON.parse(e.data);if(pending.has(m.id)){const [r,j]=pending.get(m.id);pending.delete(m.id);m.error?j(m.error):r(m.result)}};
 const send=(method,params={})=>new Promise((r,j)=>{const n=++id;pending.set(n,[r,j]);ws.send(JSON.stringify({id:n,method,params}))});
 const ev=async expression=>{const v=await send("Runtime.evaluate",{expression,returnByValue:true,awaitPromise:true});if(v.exceptionDetails)throw Error(v.exceptionDetails.text);return v.result.value};
 const nav=async url=>{await send("Page.navigate",{url});await until(()=>ev("document.readyState==='complete'"));await sleep(500)};
 const shot=async name=>{await sleep(400);const s=await send("Page.captureScreenshot",{format:"png"});await writeFile(join(evidence,name+".png"),Buffer.from(s.data,"base64"))};
 await send("Page.enable");await send("Emulation.setDeviceMetricsOverride",{width:1440,height:900,deviceScaleFactor:1,mobile:false});
 await nav(base+"/ui/sync");
 const api=async (path,body)=>{const r=await fetch("/api/"+path,{method:"POST",headers:{"Content-Type":"application/json","X-Cink-Request":"1"},body:JSON.stringify(body)});const data=await r.json();if(!r.ok)throw Error(JSON.stringify(data));return data};
 // Run in the isolated browser session so authentication cookies are retained.
 await ev("(async()=>{const api="+api.toString()+";await api('auth/login',{username:'admin',password:'admin'});await api('auth/password',{current_password:'admin',username:'admin',password:'isolated-parity-password'});})()");
 await ev("[...document.querySelectorAll('button')].find(b=>b.textContent.trim()==='Got it')?.click()");
 const fixtures=await ev("(async()=>{const api="+api.toString()+";const a=await api('directories',{name:'Source',mount:'media',path:'source'});const b=await api('directories',{name:'Destination',mount:'media',path:'destination'});const t=await api('operations/templates',{name:'Review fixture',settings:{source_ref:'dir:'+a.id,dest_ref:'dir:'+b.id}});return {a:a.id,b:b.id,t:t.id}})()");
 await nav(base+"/ui/sync");
 await until(()=>ev("[...document.querySelectorAll('button')].some(b=>b.textContent.trim()==='New sync job')"));
 const click=async label=>ev("[...document.querySelectorAll('button')].find(b=>b.textContent.trim().toLowerCase()==="+JSON.stringify(label.toLowerCase())+")?.click()");
 if(process.env.CINK_PARITY_AUDIT){
  await click("New sync job");await until(()=>ev("!!document.querySelector('.sync-guide')"));
  await ev("(()=>{const i=document.querySelector('[aria-label=\"Job name\"]');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(i,'Parity fixture job');i.dispatchEvent(new Event('input',{bubbles:true}));})()");
  await click("Next");await until(()=>ev("!!document.querySelector('[aria-label=\"Source directory\"]')"));
  await ev("document.querySelector('[aria-label=\"Source directory\"]').click()");await until(()=>ev("!!document.querySelector('.directory-options-list button')"));
  await ev("[...document.querySelectorAll('.directory-options-list button')].find(b=>b.querySelector('b')?.textContent==='Source')?.click()");
  await ev("document.querySelector('[aria-label=\"Destination directory\"]').click()");await until(()=>ev("!!document.querySelector('.directory-options-list button')"));
  await ev("[...document.querySelectorAll('.directory-options-list button')].find(b=>b.querySelector('b')?.textContent==='Destination')?.click()");
  await click("Next");await until(()=>ev("!!document.querySelector('.guide-review')"));await click("Save job");
  await until(()=>ev("!document.querySelector('.sync-guide')"));
  const jobs=await ev("fetch('/api/jobs').then(r=>r.json())");const job=jobs.find(j=>j.name==="Parity fixture job");if(!job)throw Error("Missing fixture");
  await ev("fetch('/api/jobs/"+job.id+"/run?analyze=true',{method:'POST',headers:{'X-Cink-Request':'1'}}).then(r=>r.json())");
  await sleep(1200);await nav(base+"/ui/dashboard");await click("Got it");
  await shot("audit-dashboard");
  await ev("window.scrollTo(0,document.body.scrollHeight)");await shot("audit-dashboard-bottom");
  await ev("window.scrollTo(0,0)");
  await ev("document.querySelector('[aria-label=\"Activity center\"]')?.click()");await until(()=>ev("!!document.querySelector('.activity-center')"));await shot("audit-activity");
  await ev("[...document.querySelectorAll('dialog[open] button[aria-label^=Close]')].at(-1)?.click()");
  await ev("document.querySelector('.header-tools-trigger')?.click()");await until(()=>ev("document.querySelector('.header-tools-trigger')?.getAttribute('aria-expanded')==='true'"));await ev("document.querySelector('[aria-label=\"Global search\"]')?.click()");await until(()=>ev("!!document.querySelector('dialog[open] input[type=search]')"));
  await ev("(()=>{const i=document.querySelector('dialog[open] input[type=search]');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(i,'Parity');i.dispatchEvent(new Event('input',{bubbles:true}));})()");
  await until(()=>ev("!!document.querySelector('.search-group-heading')"));await shot("audit-search");
  await ev("[...document.querySelectorAll('dialog[open] button[aria-label^=Close]')].at(-1)?.click()");
  await send("Emulation.setDeviceMetricsOverride",{width:390,height:844,deviceScaleFactor:1,mobile:false});
  await nav(base+"/ui/dashboard");await shot("audit-mobile-header");
  await ev("document.querySelector('[aria-label=\"Activity center\"]')?.click()");await until(()=>ev("!!document.querySelector('.activity-center')"));await shot("audit-mobile-activity");
  await ev("[...document.querySelectorAll('dialog[open] button[aria-label^=Close]')].at(-1)?.click()");
  await nav(base+"/ui/sync");await click("New sync job");await until(()=>ev("!!document.querySelector('.sync-guide')"));await shot("audit-mobile-wizard");
  await ev("(()=>{const s=[...document.querySelectorAll('.sync-guide select')].find(e=>e.parentElement.textContent.includes('Start from template'));if(s){s.value="+JSON.stringify(fixtures.t)+";s.dispatchEvent(new Event('change',{bubbles:true}))}})()");
  await shot("audit-mobile-template");
  await ev("(()=>{const i=document.querySelector('[aria-label=\"Job name\"]');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(i,'Mobile fixture');i.dispatchEvent(new Event('input',{bubbles:true}));})()");
  await click("Next");await until(()=>ev("!!document.querySelector('[aria-label=\"Source directory\"]')"));await shot("audit-mobile-directories");
  await send("Emulation.setDeviceMetricsOverride",{width:1440,height:900,deviceScaleFactor:1,mobile:false});
  await nav(base+"/ui/sync?job="+job.id);await until(()=>ev("!!document.querySelector('.job-detail-dialog[open]')"));await shot("audit-job-details");
  await nav(base+"/?ui=legacy#sync");await until(()=>ev("!document.querySelector('.cink-react')&&!!document.querySelector('#view')"));
  await ev("[...document.querySelectorAll('button')].find(b=>b.getAttribute('aria-label')==='Details')?.click()");await sleep(800);await shot("audit-legacy-job");
  await nav(base+"/?ui=legacy#dashboard");await until(()=>ev("!document.querySelector('.cink-react')&&location.hash==='#dashboard'"));await shot("audit-legacy-dashboard");
  console.log("Audit evidence:",evidence);
 }else if(process.env.CINK_PARITY_SELECTORS){
  await click("New sync job");await until(()=>ev("!!document.querySelector('.sync-guide')"));
  await ev("(()=>{const i=document.querySelector('[aria-label=\"Job name\"]');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(i,'Parity fixture job');i.dispatchEvent(new Event('input',{bubbles:true}));})()");
  await click("Next");await until(()=>ev("!!document.querySelector('[aria-label=\"Source directory\"]')"));
  await ev("document.querySelector('[aria-label=\"Source directory\"]').click()");
  await until(()=>ev("!!document.querySelector('.directory-options-list button')"));await shot("selector-desktop-open");
  await ev("[...document.querySelectorAll('.directory-options-list button')].find(b=>b.textContent.includes('Source'))?.click()");
  await ev("document.querySelector('[aria-label=\"Destination directory\"]').click()");
  await until(()=>ev("!!document.querySelector('.directory-options-list button')"));await ev("[...document.querySelectorAll('.directory-options-list button')].find(b=>b.textContent.includes('Destination'))?.click()");
  await shot("selector-desktop-selected");
  await click("Back");await until(()=>ev("!!document.querySelector('[aria-label=\"Job name\"]')"));
  await click("Advanced form");await until(()=>ev("!!document.querySelector('.job-editor')"));
  await ev("document.querySelector('.job-editor [aria-label=\"Source directory\"]')?.click()");await until(()=>ev("!!document.querySelector('.job-editor .directory-options-list button')"));
  await shot("selector-advanced-open");
  await ev("[...document.querySelectorAll('.job-editor .directory-options-list button')].find(b=>b.querySelector('b')?.textContent==='Source')?.click()");
  await shot("selector-advanced-selected");
  await ev("[...document.querySelectorAll('dialog[open] button[aria-label^=Close]')].at(-1)?.click()");
  await click("New sync job");await until(()=>ev("!!document.querySelector('.sync-guide')"));
  await ev("(()=>{const i=document.querySelector('[aria-label=\"Job name\"]');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(i,'Parity fixture job');i.dispatchEvent(new Event('input',{bubbles:true}));})()");
  await click("Next");await until(()=>ev("!!document.querySelector('[aria-label=\"Source directory\"]')"));
  await send("Emulation.setDeviceMetricsOverride",{width:390,height:844,deviceScaleFactor:1,mobile:false});
  await ev("document.querySelector('[aria-label=\"Source directory\"]').click()");await until(()=>ev("!!document.querySelector('.directory-options-list button')"));await shot("selector-mobile-open");
  for(const [key,windowsVirtualKeyCode] of [["ArrowDown",40],["Enter",13]]){await send("Input.dispatchKeyEvent",{type:"keyDown",key,code:key,windowsVirtualKeyCode,...(key==="Enter"?{text:"\r"}:{})});await send("Input.dispatchKeyEvent",{type:"keyUp",key,code:key,windowsVirtualKeyCode});console.log(key,"focus:",await ev("document.activeElement?.outerHTML.slice(0,180)"))}
  console.log("Keyboard selector closed:",await ev("!document.querySelector('.directory-options')"));
  await ev("[...document.querySelectorAll('dialog[open] button[aria-label^=Close]')].at(-1)?.click()");
  await send("Emulation.setDeviceMetricsOverride",{width:1440,height:900,deviceScaleFactor:1,mobile:false});
  await nav(base+"/ui/dashboard");await until(()=>ev("!!document.querySelector('.header-tools-trigger')"));
  await click("Got it");await ev("document.querySelector('.header-tools-trigger')?.click()");await until(()=>ev("document.querySelector('.header-tools-trigger')?.getAttribute('aria-expanded')==='true'"));await ev("document.querySelector('[aria-label=\"Global search\"]').click()");
  await until(()=>ev("!!document.querySelector('dialog[open] input[type=search]')"));
  await ev("(()=>{const i=document.querySelector('dialog[open] input[type=search]');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(i,'Source');i.dispatchEvent(new Event('input',{bubbles:true}));})()");
  await until(()=>ev("!!document.querySelector('.search-group-heading')"));await shot("selector-grouped-search");
  await ev("[...document.querySelectorAll('dialog[open] button[aria-label^=Close]')].at(-1)?.click()");
  // Storage preflight appears during a running transfer, which this visual test does not start.
  console.log("Selector evidence:",evidence);
 }else if(process.env.CINK_PARITY_FEATURES){
  await click("New sync job");await until(()=>ev("!!document.querySelector('.sync-guide')"));
  await ev("(()=>{const i=document.querySelector('[aria-label=\"Job name\"]');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(i,'Parity fixture job');i.dispatchEvent(new Event('input',{bubbles:true}));})()");
  await click("Next");await until(()=>ev("!!document.querySelector('[aria-label=\"Source folder\"]')"));
  await until(()=>ev("Array.from(document.querySelector('[aria-label=\"Source folder\"]')?.options||[]).some(o=>o.value==="+JSON.stringify("dir:"+fixtures.a)+")"));
  await ev("(()=>{for(const [label,id] of "+JSON.stringify([["Source folder","dir:"+fixtures.a],["Destination folder","dir:"+fixtures.b]])+"){const s=document.querySelector('[aria-label=\"'+label+'\"]');s.value=id;s.dispatchEvent(new Event('change',{bubbles:true}));}})()");
  await click("Next");await until(()=>ev("!!document.querySelector('.guide-review')"));await click("Save job");
  await until(()=>ev("!document.querySelector('.sync-guide')"));
  const jobs=await ev("fetch('/api/jobs').then(r=>r.json())");const job=jobs.find(j=>j.name==="Parity fixture job");
  if(!job)throw Error("Fixture job was not saved");
  await ev("fetch('/api/jobs/"+job.id+"/run?analyze=true',{method:'POST',headers:{'X-Cink-Request':'1'}}).then(r=>r.json())");
  await sleep(1500);
  await nav(base+"/ui/sync?job="+job.id);await until(()=>ev("!!document.querySelector('.job-detail-dialog[open]')"));await shot("react-job-details");
  await ev("document.querySelector('.job-detail-dialog')?.scrollTo(0,10000)");await shot("react-job-details-bottom");
  await ev("document.querySelector('.job-detail-dialog button[aria-label=Close]')?.click()");
  await nav(base+"/ui/dashboard");await until(()=>ev("!!document.querySelector('.header-tools-trigger')"));
  await click("Got it");await ev("document.querySelector('.header-tools-trigger')?.click()");await until(()=>ev("document.querySelector('.header-tools-trigger')?.getAttribute('aria-expanded')==='true'"));await ev("document.querySelector('[aria-label=\"Global search\"]')?.click()");
  await until(()=>ev("!!document.querySelector('dialog[open] input[type=search]')"));
  await ev("(()=>{const i=document.querySelector('dialog[open] input[type=search]');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(i,'Parity fixture');i.dispatchEvent(new Event('input',{bubbles:true}));})()");
  await until(()=>ev("!!document.querySelector('dialog[open] a')"));await shot("react-search-result");
  await ev("[...document.querySelectorAll('dialog[open] button[aria-label^=Close]')].at(-1)?.click()");
  await click("History");await sleep(600);await shot("react-history");
  await ev("[...document.querySelectorAll('dialog[open] button[aria-label^=Close]')].at(-1)?.click()");
  await nav(base+"/ui/settings#notifications");await until(()=>ev("document.body.innerText.includes('Delivery history')"));
  await click("Got it");await ev("[...document.querySelectorAll('h2,h3')].find(e=>e.textContent.trim()==='Delivery history')?.scrollIntoView({block:'center'})");
  await shot("react-delivery-history");
  await click("All Settings");await sleep(500);
  await ev("[...document.querySelectorAll('h2,h3')].find(e=>e.textContent.trim()==='Delivery history')?.scrollIntoView({block:'center'})");
  await shot("react-delivery-history-all");
  await nav(base+"/ui/settings#backups");await until(()=>ev("document.body.innerText.includes('Set up backup password')"));
  await click("Got it");await click("Set up backup password");
  await until(()=>ev("!!document.querySelector('dialog[open]')"));await shot("react-backup-setup");
  await ev("(()=>{const d=document.querySelector('dialog[open]'),set=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set;for(const [n,v] of Object.entries({new_password:'isolated-backup-password',confirm_password:'isolated-backup-password',password:'isolated-parity-password'})){const i=d.querySelector('[name='+n+']');set.call(i,v);i.dispatchEvent(new Event('input',{bubbles:true}));}d.querySelector('form').requestSubmit()})()");
  await until(()=>ev("document.body.innerText.includes('Backup encryption configured')"));
  await click("Back up now");await until(()=>ev("!!document.querySelector('dialog.settings-recovery-dialog[open]')"));
  await shot("react-backup-confirm");
  await ev("(()=>{const d=document.querySelector('dialog.settings-recovery-dialog[open]'),i=d.querySelector('input[type=password]');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(i,'isolated-parity-password');i.dispatchEvent(new Event('input',{bubbles:true}));const fetchOriginal=window.fetch;window.fetch=async(...args)=>{const r=await fetchOriginal(...args);if(String(args[0]).includes('settings/backups/run'))await new Promise(resolve=>setTimeout(resolve,1200));return r};d.querySelector('form').requestSubmit()})()");
  await until(()=>ev("!!document.querySelector('dialog.wait-dialog[open]')"));
  const waitShot=await send("Page.captureScreenshot",{format:"png"});await writeFile(join(evidence,"react-backup-wait.png"),Buffer.from(waitShot.data,"base64"));
  await until(()=>ev("!document.querySelector('dialog.wait-dialog[open]')"));
  await nav(base+"/?ui=legacy#sync");await sleep(700);
  await ev("[...document.querySelectorAll('button')].find(b=>b.getAttribute('aria-label')==='Details')?.click()");
  await sleep(600);await shot("legacy-job-details");
  console.log("Feature evidence:",evidence);
 }else{
 await nav(base+"/ui/sync");
 for(const [theme,palette,name] of (process.env.CINK_PARITY_SETTINGS_ONLY?[]:[["dark","mint","dark"],["dark","amber","gold"],["light","amber","light-gold"],["light","mint","light"]])){
  await ev("localStorage.setItem('theme',"+JSON.stringify(theme)+");localStorage.setItem('palette-"+theme+"',"+JSON.stringify(palette)+");window.dispatchEvent(new Event('cink-theme-change'))");
  await click("New sync job");await until(()=>ev("!!document.querySelector('.sync-guide')"));
  await shot(name+"-wizard");
  await ev("(()=>{const i=document.querySelector('[aria-label=\"Job name\"]');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(i,'Review fixture');i.dispatchEvent(new Event('input',{bubbles:true}));})()");
  await click("Next");await until(()=>ev("!!document.querySelector('[aria-label=\"Source folder\"]')"));
  await ev("(()=>{for(const [label,id] of "+JSON.stringify([["Source folder","dir:"+fixtures.a],["Destination folder","dir:"+fixtures.b]])+"){const s=document.querySelector('[aria-label=\"'+label+'\"]');s.value=id;s.dispatchEvent(new Event('change',{bubbles:true}));}})()");
  await click("Next");await until(()=>ev("!!document.querySelector('.guide-review')"));await shot(name+"-review");
  await click("Advanced form");await until(()=>ev("!!document.querySelector('.job-editor')"));
  await click("Save as template");await until(()=>ev("[...document.querySelectorAll('dialog[open]')].length>1"));await shot(name+"-template");
  await ev("document.querySelector('dialog[open]:last-of-type button[aria-label^=Close]')?.click()");
  await ev("document.querySelector('.sync-editor-footer button:nth-child(2)')?.click()");
  await nav(base+"/ui/settings#app-details");
  await until(()=>ev("!!document.querySelector('.diagnostic-grid')"));
  await click("Got it");await sleep(300);
  await ev("document.querySelector('.diagnostic-grid')?.scrollIntoView({block:'center'})");await shot(name+"-settings");
  await click("Run diagnostics");await until(()=>ev("document.querySelector('.diagnostic-grid')?.textContent.includes('Healthy')"));await ev("document.querySelector('.diagnostic-grid')?.scrollIntoView({block:'center'})");await shot(name+"-diagnostics");
  await nav(base+"/ui/sync");
 }
 if(!process.env.CINK_PARITY_SETTINGS_ONLY){
 await send("Emulation.setDeviceMetricsOverride",{width:390,height:844,deviceScaleFactor:1,mobile:false});
 await ev("localStorage.setItem('theme','light');localStorage.setItem('palette-light','amber');window.dispatchEvent(new Event('cink-theme-change'))");
 await click("New sync job");await until(()=>ev("!!document.querySelector('.sync-guide')"));
 await shot("mobile-light-gold-wizard");
 await send("Input.dispatchKeyEvent",{type:"keyDown",key:"Tab",code:"Tab",windowsVirtualKeyCode:9});
 await send("Input.dispatchKeyEvent",{type:"keyUp",key:"Tab",code:"Tab",windowsVirtualKeyCode:9});
 console.log("Mobile focus:",await ev("({tag:document.activeElement?.tagName,label:document.activeElement?.getAttribute('aria-label'),dialogWidth:document.querySelector('dialog[open]')?.getBoundingClientRect().width,scrollWidth:document.querySelector('dialog[open]')?.scrollWidth})"));
 await send("Input.dispatchKeyEvent",{type:"keyDown",key:"Escape",code:"Escape",windowsVirtualKeyCode:27});
 await send("Input.dispatchKeyEvent",{type:"keyUp",key:"Escape",code:"Escape",windowsVirtualKeyCode:27});
 console.log("Escape closed:",await ev("!document.querySelector('.sync-guide')"));
 await send("Emulation.setDeviceMetricsOverride",{width:900,height:900,deviceScaleFactor:1,mobile:false});
 await click("New sync job");await until(()=>ev("!!document.querySelector('.sync-guide')"));await shot("tablet-light-gold-wizard");
 await ev("[...document.querySelectorAll('dialog[open] button[aria-label^=Close]')].at(-1)?.click()");
 await send("Emulation.setDeviceMetricsOverride",{width:1440,height:900,deviceScaleFactor:1,mobile:false});
 await nav(base+"/?ui=legacy#sync");await shot("legacy-sync");
 await click("New sync job");await sleep(600);await shot("legacy-job-form");
 await send("Input.dispatchKeyEvent",{type:"keyDown",key:"Escape",code:"Escape",windowsVirtualKeyCode:27});
 await send("Input.dispatchKeyEvent",{type:"keyUp",key:"Escape",code:"Escape",windowsVirtualKeyCode:27});
 }
 await ev("localStorage.setItem('theme','light');localStorage.setItem('palette-light','amber');window.dispatchEvent(new Event('cink-theme-change'))");
 for(const ui of ["legacy","react"]){
  await nav(base+(ui==="legacy"?"/?ui=legacy#settings":"/ui/settings"));
  await click("Got it");await sleep(500);
  await click("App details");await sleep(500);
  await ev("(()=>{const e=[...document.querySelectorAll('h2,h3,h4')].find(e=>e.textContent.trim().toLowerCase()==='app details');if(e)window.scrollTo(0,e.getBoundingClientRect().top+scrollY-120)})()");
  await sleep(400);
  await shot(ui+"-settings-app-tab");
  await click("All Settings");await sleep(500);
  await ev("(()=>{const e=[...document.querySelectorAll('summary')].find(e=>e.textContent.trim().toLowerCase()==='app details');if(e&&!e.parentElement.open)e.click()})()");
  await sleep(500);
  await ev("(()=>{const e=[...document.querySelectorAll('summary')].find(e=>e.textContent.trim().toLowerCase()==='app details');if(e)window.scrollTo(0,e.getBoundingClientRect().top+scrollY-120)})()");
  await sleep(400);
  await shot(ui+"-settings-all");
 }
 }
 console.log("Evidence:",evidence);
}finally{await closeIsolatedBrowser(ws);await cleanupIsolatedRun(root,"cink-parity-",[edge,server]);}
