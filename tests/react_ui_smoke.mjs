// Isolated Windows Edge smoke test. Requires a local frontend production build.
import { spawn } from "node:child_process";
import { mkdtemp, mkdir, writeFile, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomBytes, createHmac } from "node:crypto";
import { createServer } from "node:net";
import assert from "node:assert/strict";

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
await writeFile(key,randomBytes(32).toString("base64url")+"=");
const server=spawn(process.env.CINK_TEST_PYTHON||"python",["-m","uvicorn","app.main:app","--host","127.0.0.1","--port",String(port)],{
  env:{...process.env,APP_DATA_DIR:join(root,"data"),CREDENTIAL_KEY:"",CREDENTIAL_KEY_FILE:key,SYNC_MOUNTS:media,TZ:"UTC",CINK_UI:"react",CINK_UI_PAGES:"all"},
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
    const reply=await Promise.race([result,sleep(7000).then(()=>{throw Error("Browser command timed out");})]);
    if(reply.error)throw Error(reply.error.message);
    return reply.result;
  }
  async function evaluate(expression) {
    const r=await command("Runtime.evaluate",{expression,returnByValue:true,awaitPromise:true});
    if(r.exceptionDetails)throw Error(r.exceptionDetails.text);
    return r.result.value;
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
  await fill({current_password:"admin",password:"isolated-test-password",confirm:"isolated-test-password"});
  await wait(()=>evaluate("document.body.innerText.includes('Sync overview')"));
  for(const width of [1440,900,390]) {
    await command("Emulation.setDeviceMetricsOverride",{width,height:900,deviceScaleFactor:1,mobile:false});
    for(const page of ["dashboard","sync","directories","sources","files","settings"]) {
      await command("Page.navigate",{url:url+"/ui/"+page});
      const label={dashboard:"Dashboard",sync:"Sync operations",directories:"Directories",sources:"Sync sources",files:"File manager",settings:"Settings"}[page];
      await wait(()=>evaluate("location.pathname==="+JSON.stringify("/ui/"+page)+" && document.querySelector('main h2')?.textContent==="+JSON.stringify(label)+" || location.pathname==="+JSON.stringify("/ui/"+page)+" && document.querySelector('main h1')?.textContent==="+JSON.stringify(label)));
      assert.ok(await evaluate("document.documentElement.scrollWidth <= window.innerWidth + 1"),page+" overflows at "+width);
      if(page==="dashboard") {
        const shot=await command("Page.captureScreenshot",{format:"png"});
        await writeFile(join(root,"dashboard-"+width+".png"),Buffer.from(shot.data,"base64"));
      }
    }
  }
  const fixture=await evaluate("(async()=>{const h={'Content-Type':'application/json','X-Cink-Request':'1'};const mounts=await (await fetch('/api/mounts')).json();const ids=[];for(const path of ['source','destination']){const r=await fetch('/api/directories',{method:'POST',headers:h,body:JSON.stringify({name:path,mount:mounts[0].id,path})});if(!r.ok)throw Error('Fixture failed');ids.push((await r.json()).id)}return ids})()");
  await command("Page.navigate",{url:url+"/ui/sync"});
  await wait(()=>evaluate("!!document.querySelector('main') && document.body.innerText.includes('New sync job')"));
  await evaluate("[...document.querySelectorAll('button')].find(b=>b.textContent==='New sync job').click()");
  await wait(()=>evaluate("!!document.querySelector('[aria-label=\"Sync job name\"]')"));
  await wait(()=>evaluate("Array.from(document.querySelector('[aria-label=\"Source directory\"]')?.options||[]).some(o=>o.value==="+JSON.stringify("dir:"+fixture[0])+")"));
  await evaluate("(()=>{const input=document.querySelector('[aria-label=\"Sync job name\"]');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,'Smoke job');input.dispatchEvent(new Event('input',{bubbles:true}));"+
    "for(const [label,id] of "+JSON.stringify([["Source directory","dir:"+fixture[0]],["Destination directory","dir:"+fixture[1]]])+"){const s=document.querySelector('[aria-label=\"'+label+'\"]');s.value=id;s.dispatchEvent(new Event('change',{bubbles:true}));}})()");
  await evaluate("[...document.querySelectorAll('button')].find(b=>b.textContent==='Save sync job').click()");
  try {await wait(async()=>{const jobs=await evaluate("fetch('/api/jobs').then(r=>r.json())");return jobs.some(j=>j.name==="Smoke job");});}
  catch(e){console.error("Sync form state:",await evaluate("document.body.innerText.slice(-2500)"));throw e;}
  await command("Page.navigate",{url:url+"/?ui=legacy#dashboard"});
  await wait(()=>evaluate("!!document.querySelector('.dashboard-cards')"));
  await wait(()=>evaluate("!!changelogData && (!!document.querySelector('.whats-new-dialog[open]') || !changelogData.unread)"));
  await evaluate("document.querySelector('[data-dismiss-release]')?.click()");
  for(const width of [1440,900,390]) {
    await command("Emulation.setDeviceMetricsOverride",{width,height:900,deviceScaleFactor:1,mobile:false});
    await sleep(500);
    const shot=await command("Page.captureScreenshot",{format:"png"});
    await writeFile(join(root,"legacy-dashboard-"+width+".png"),Buffer.from(shot.data,"base64"));
  }
  const post=async(path,body)=>evaluate("(async()=>{const r=await fetch("+JSON.stringify("/api/"+path)+",{method:'POST',headers:{'Content-Type':'application/json','X-Cink-Request':'1'},body:"+JSON.stringify(JSON.stringify(body))+"});if(!r.ok)throw Error('Request failed '+r.status);return r.json()})()");
  const setup=await post("auth/mfa/setup",{password:"isolated-test-password"});
  const confirmed=await post("auth/mfa/confirm",{code:totp(setup.secret)});
  await post("auth/logout",{});
  await command("Page.navigate",{url:url+"/ui/dashboard"});
  await wait(()=>evaluate("!!document.querySelector('input[name=username]')"));
  await fill({username:"admin",password:"isolated-test-password"});
  await wait(()=>evaluate("!!document.querySelector('input[name=code]')"));
  await fill({code:confirmed.recovery_codes[0]});
  await wait(()=>evaluate("document.body.innerText.includes('Sync overview')"));
  await post("auth/logout",{});
  await evaluate("[...document.querySelectorAll('button')].find(b=>b.textContent==='7 days').click()");
  await wait(()=>evaluate("!!document.querySelector('input[name=username]')"));
  console.log("React and legacy smoke checks passed. Screenshots:",root);
} finally {
  ws?.close();edge?.kill();server.kill();
}
