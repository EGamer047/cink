// Isolated Windows Edge smoke test. Requires a local frontend production build.
import { spawn } from "node:child_process";
import { mkdtemp, mkdir, writeFile, readFile, copyFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomBytes, createHmac } from "node:crypto";
import { createServer } from "node:net";
import assert from "node:assert/strict";
import { cleanupIsolatedRun, closeIsolatedBrowser } from "./isolated_process_cleanup.mjs";

const root=await mkdtemp(join(tmpdir(),"cink-react-smoke-"));
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
function totp(secret) {
  const alphabet="ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";let bits=0,value=0;const bytes=[];
  for(const c of secret){value=(value<<5)|alphabet.indexOf(c);bits+=5;if(bits>=8){bytes.push((value>>>(bits-8))&255);bits-=8;}}
  const counter=Buffer.alloc(8);counter.writeBigUInt64BE(BigInt(Math.floor(Date.now()/30000)));
  const digest=createHmac("sha1",Buffer.from(bytes)).update(counter).digest(),offset=digest[19]&15;
  return ((digest.readUInt32BE(offset)&0x7fffffff)%1000000).toString().padStart(6,"0");
}
async function wait(fn) {
  const deadline=Date.now()+25000;
  while(Date.now()<deadline){try{const result=await fn();if(result)return result;}catch{}await sleep(200);}
  throw Error("Timed out waiting for browser");
}
const port=await new Promise(r=>{const s=createServer().listen(0,"127.0.0.1",()=>{const p=s.address().port;s.close(()=>r(p));});});
const url="http://127.0.0.1:"+port, media=join(root,"media"), key=join(root,"key"), profile=join(root,"edge");
await mkdir(media);await mkdir(join(media,"source"));await mkdir(join(media,"destination"));
for(let i=0;i<6;i++)await mkdir(join(media,"scroll-"+i));
await writeFile(key,randomBytes(32).toString("base64url")+"=");
const server=spawn(process.env.CINK_TEST_PYTHON||"python",["-m","uvicorn","app.main:app","--host","127.0.0.1","--port",String(port)],{
  env:{...process.env,APP_DATA_DIR:join(root,"data"),CINK_BACKUP_DIR:join(root,"backups"),CREDENTIAL_KEY:"",CREDENTIAL_KEY_FILE:key,SYNC_MOUNTS:media,TZ:"UTC"},
  windowsHide:true,stdio:"ignore"
});
let edge,ws;
try {
  await wait(async()=>(await fetch(url+"/health")).ok);
  edge=spawn(process.env.CINK_TEST_EDGE||"C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",[
    "--headless=new","--disable-gpu","--no-first-run","--remote-debugging-port=0","--user-data-dir="+profile,"about:blank"
  ],{windowsHide:true,stdio:"ignore"});
  const debugPort=await wait(async()=>(await readFile(join(profile,"DevToolsActivePort"),"utf8")).split("\n")[0]);
  const tab=await (await fetch("http://127.0.0.1:"+debugPort+"/json/new?"+url+"/ui/dashboard",{method:"PUT"})).json();
  ws=new WebSocket(tab.webSocketDebuggerUrl);
  await new Promise((r,j)=>{ws.onopen=r;ws.onerror=j;});
  let sequence=0;const pending=new Map();
  ws.onmessage=e=>{const m=JSON.parse(e.data);if(pending.has(m.id)){pending.get(m.id)(m);pending.delete(m.id);}};
  async function command(method,params={}) {
    const id=++sequence;
    const result=new Promise(r=>pending.set(id,r));
    ws.send(JSON.stringify({id,method,params}));
    let timer;
    const timeout=new Promise((_,reject)=>{timer=setTimeout(()=>{pending.delete(id);reject(Error("Browser command timed out: "+method));},method==="Page.captureScreenshot"?20000:7000);});
    let reply;
    try { reply=await Promise.race([result,timeout]); } finally { clearTimeout(timer); }
    if(reply.error)throw Error(reply.error.message);
    return reply.result;
  }
  async function evaluate(expression) {
    const r=await command("Runtime.evaluate",{expression,returnByValue:true,awaitPromise:true});
    if(r.exceptionDetails)throw Error(r.exceptionDetails.exception?.description||r.exceptionDetails.text);
    return r.result.value;
  }
  async function openTools() {
    await evaluate("(()=>{const b=document.querySelector('.header-tools-trigger');if(b&&b.getAttribute('aria-expanded')!=='true')b.click()})()");
    await wait(()=>evaluate("document.querySelector('.header-tools-trigger')?.getAttribute('aria-expanded')==='true'"));
  }
  async function fill(values) {
    await evaluate("(()=>{const f=document.querySelector('form'); const set=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set;"+
      Object.entries(values).map(([name,value])=>"set.call(f.elements["+JSON.stringify(name)+"],"+JSON.stringify(value)+");f.elements["+JSON.stringify(name)+"].dispatchEvent(new Event('input',{bubbles:true}));").join("")+
      "f.requestSubmit();})()");
  }
  await command("Page.enable");
  await command("Page.navigate",{url:url+"/ui/dashboard"});
  try { await wait(()=>evaluate("!!document.querySelector('input[name=username]')")); }
  catch(e){console.error("Browser state:",await evaluate("location.href+' '+document.body.innerText.slice(0,1000)"));throw e;}
  await fill({username:"admin",password:"admin"});
  await wait(()=>evaluate("!!document.querySelector('input[name=current_password]')"));
  assert.equal(await evaluate("document.querySelector('[name=current_password]').value"),"admin");
  assert.equal(await evaluate("document.querySelector('[name=password]').value"),"");
  assert.equal(await evaluate("document.querySelector('[name=confirm]').value"),"");
  assert.equal(await evaluate("document.querySelectorAll('button[aria-label^=Show]').length"),3);
  assert.equal(await evaluate("!!(document.querySelector('[name=confirm]').compareDocumentPosition(document.querySelector('.password-strength')) & Node.DOCUMENT_POSITION_FOLLOWING)"),true);
  await fill({current_password:"admin",password:"isolated-test-password",confirm:"isolated-test-password"});
  await wait(()=>evaluate("document.body.innerText.includes('Sync overview')"));
  await wait(()=>evaluate("!!document.querySelector('dialog[open] .whats-new-content')"));
  await evaluate("document.querySelector('dialog[open] .whats-new-footer button.primary').click()");
  await wait(()=>evaluate("!document.querySelector('dialog[open]')"));
  const request=async(path,method="GET",body)=>evaluate("(async()=>{const r=await fetch("+JSON.stringify("/api/"+path)+",{method:"+JSON.stringify(method)+",headers:{'Content-Type':'application/json','X-Cink-Request':'1'}"+(body===undefined?"":",body:"+JSON.stringify(JSON.stringify(body)))+"});if(!r.ok)throw Error('HTTP '+r.status);return r.json()})()");
  const onboarding=await request("onboarding");
  await request("onboarding","PUT",{...onboarding,disabled:true});
  const names={dashboard:"Dashboard",sync:"Sync operations",directories:"Directories",sources:"Sync sources",files:"File manager",settings:"Settings",users:"User management"};
  for(const theme of ["dark","light"]){
    await command("Page.navigate",{url:url+"/ui/settings#theme"});
    await wait(()=>evaluate("!!document.querySelector('.platform-controls')"));
    await evaluate("[...document.querySelectorAll('.platform-controls button')].find(b=>b.textContent.trim()==="+JSON.stringify(theme==="light"?"Light":"Dark")+").click()");
    await wait(()=>evaluate("document.documentElement.dataset.theme==="+JSON.stringify(theme)+" && fetch('/api/settings/theme').then(r=>r.json()).then(p=>p.theme==="+JSON.stringify(theme)+")"));
    for(const width of [1440,900,390]){
      await command("Emulation.setDeviceMetricsOverride",{width,height:900,deviceScaleFactor:1,mobile:false});
      for(const [page,label] of Object.entries(names)){
        await command("Page.navigate",{url:url+"/ui/"+page});
        await wait(()=>evaluate("location.pathname==="+JSON.stringify("/ui/"+page)+" && [...document.querySelectorAll('main h1,main h2')].some(e=>e.textContent==="+JSON.stringify(label)+")"));
        await wait(()=>evaluate("document.documentElement.dataset.theme==="+JSON.stringify(theme)));
        assert.ok(await evaluate("document.documentElement.scrollWidth<=innerWidth+1"),theme+" "+width+" "+page+" horizontal overflow");
        assert.equal(await evaluate("[...document.querySelectorAll('a[href]')].some(a=>a.getAttribute('href')?.includes('ui=legacy'))"),false);
        if(process.env.CINK_SMOKE_EVIDENCE_DIR && page==="dashboard"){
          const shot=await command("Page.captureScreenshot",{format:"png"});
          await writeFile(join(root,"retirement-"+theme+"-"+width+".png"),Buffer.from(shot.data,"base64"));
        }
      }
      console.log("Passed routes",theme,width);
    }
  }
  await command("Emulation.setDeviceMetricsOverride",{width:1440,height:900,deviceScaleFactor:1,mobile:false});
  await command("Page.navigate",{url:url+"/ui/settings#general"});
  await wait(()=>evaluate("!!document.querySelector('.react-settings-tabs')"));
  await evaluate("[...document.querySelectorAll('.react-settings-tabs button')].find(b=>b.textContent==='Theme').click()");
  await wait(()=>evaluate("location.hash==='#theme' && !!document.querySelector('.theme-controls')"));
  await command("Input.dispatchKeyEvent",{type:"keyDown",key:"Tab",code:"Tab",windowsVirtualKeyCode:9});
  await command("Input.dispatchKeyEvent",{type:"keyUp",key:"Tab",code:"Tab",windowsVirtualKeyCode:9});
  assert.ok(await evaluate("document.activeElement!==document.body"),"Tab must focus a control");
  await request("users","POST",{username:"retirement-general",password:"initial-password-123",role:"general"});
  await request("users","POST",{username:"retirement-network",password:"initial-password-123",role:"network"});
  for(const role of ["general","network"]){
    await request("auth/login","POST",{username:"retirement-"+role,password:"initial-password-123"});
    await request("auth/password","POST",{username:"retirement-"+role,current_password:"initial-password-123",password:"changed-password-123"});
    await command("Page.navigate",{url:url+"/ui/settings"});
    await wait(()=>evaluate("!!document.querySelector('.react-settings-tabs')"));
    const tabs=await evaluate("[...document.querySelectorAll('.react-settings-tabs button')].map(b=>b.textContent)");
    assert.ok(!tabs.includes("Backups")&&!tabs.includes("Users"),role+" restricted settings");
    await command("Page.navigate",{url:url+"/ui/users"});
    await wait(()=>evaluate("location.pathname==='/ui/dashboard' && document.body.innerText.includes('Sync overview')"));
    console.log("Passed restricted navigation",role);
  }
  console.log("React retirement isolated UI smoke passed.");
} finally {
  await closeIsolatedBrowser(ws);
  await cleanupIsolatedRun(root,"cink-react-smoke-",[edge,server],process.env.CINK_SMOKE_EVIDENCE_DIR);
}



