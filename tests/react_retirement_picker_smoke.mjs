// Isolated Windows Edge smoke test. Requires a local frontend production build.
import { spawn } from "node:child_process";
import { mkdtemp, mkdir, writeFile, readFile } from "node:fs/promises";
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
  await evaluate("(async()=>{const h={'Content-Type':'application/json','X-Cink-Request':'1'};const o=await(await fetch('/api/onboarding')).json();await fetch('/api/onboarding',{method:'PUT',headers:h,body:JSON.stringify({...o,disabled:true})})})()");
  const fixture=await evaluate("(async()=>{const h={'Content-Type':'application/json','X-Cink-Request':'1'};const mounts=await(await fetch('/api/mounts')).json();const result=[];for(const path of ['source','destination']){const r=await fetch('/api/directories',{method:'POST',headers:h,body:JSON.stringify({name:path,mount:mounts[0].id,path})});result.push([r.status,await r.json()])}return {mounts,result}})()");
  console.log("Disposable fixture",JSON.stringify(fixture));
  await command("Emulation.setDeviceMetricsOverride",{width:1319,height:1135,deviceScaleFactor:1,mobile:false});
  await command("Page.navigate",{url:url+"/ui/sync"});
  await wait(()=>evaluate("document.body.innerText.includes('New sync job')"));
  await evaluate("[...document.querySelectorAll('button')].find(b=>b.textContent==='New sync job').click()");
  await wait(()=>evaluate("!!document.querySelector('[aria-label=\"Job name\"]')"));
  await evaluate("(()=>{const i=document.querySelector('[aria-label=\"Job name\"]');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(i,'Smoke job');i.dispatchEvent(new Event('input',{bubbles:true}))})()");
  await evaluate("[...document.querySelectorAll('dialog[open] button')].find(b=>b.textContent==='Next').click()");
  await wait(()=>evaluate("!!document.querySelector('[aria-label=\"Source directory\"]')"));
  for(const [label,name] of [["Source directory","source"],["Destination directory","destination"]]){
    await evaluate("document.querySelector("+JSON.stringify('[aria-label="'+label+'"]')+").click()");
    await wait(()=>evaluate("!!document.querySelector('.directory-options-list')"));
    console.log("Picker",label,await evaluate("document.querySelector('dialog[open]').innerText"));
    await wait(()=>evaluate("[...document.querySelectorAll('.directory-options-list button')].some(b=>b.querySelector('b')?.textContent==="+JSON.stringify(name)+")"));
    await evaluate("[...document.querySelectorAll('.directory-options-list button')].find(b=>b.querySelector('b')?.textContent==="+JSON.stringify(name)+").click()");
  }
  console.log("Picker isolated test passed");
} finally {
  await closeIsolatedBrowser(ws);
  await cleanupIsolatedRun(root,"cink-react-smoke-",[edge,server],process.env.CINK_SMOKE_EVIDENCE_DIR);
}

