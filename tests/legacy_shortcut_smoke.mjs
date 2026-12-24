// Isolated Windows Edge smoke test. Requires a local frontend production build.
import { spawn } from "node:child_process";
import { mkdtemp, mkdir, writeFile, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomBytes } from "node:crypto";
import { createServer } from "node:net";
import assert from "node:assert/strict";
import { cleanupIsolatedRun, closeIsolatedBrowser } from "./isolated_process_cleanup.mjs";

const root=await mkdtemp(join(tmpdir(),"cink-parity-"));
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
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
  env:{...process.env,APP_DATA_DIR:join(root,"data"),CINK_BACKUP_DIR:join(root,"backups"),CREDENTIAL_KEY:"",CREDENTIAL_KEY_FILE:key,SYNC_MOUNTS:media,TZ:"UTC",CINK_UI:"react",CINK_UI_PAGES:"all"},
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
  await command("Page.navigate",{url:url+"/?ui=legacy#dashboard"});
  await wait(()=>evaluate("typeof ready!=='undefined' && ready && !!document.querySelector('.legacy-tools-trigger')"));
  await evaluate("(async()=>{const r=await fetch('/api/preferences/shortcuts').then(r=>r.json());r.shortcuts.search='Ctrl Shift o';const res=await fetch('/api/preferences/shortcuts',{method:'PUT',headers:{'Content-Type':'application/json','X-Cink-Request':'1'},body:JSON.stringify({shortcuts:r.shortcuts})});if(!res.ok)throw Error(await res.text())})()");
  await command("Page.navigate",{url:url+"/?ui=legacy#dashboard"});
  await wait(()=>evaluate("typeof ready!=='undefined' && ready && !!document.querySelector('.legacy-tools-trigger')"));
  await sleep(600);
  async function press(key,code,vk,modifiers=0){
    for(const type of ["keyDown","keyUp"])await command("Input.dispatchKeyEvent",{type,key,code,windowsVirtualKeyCode:vk,modifiers});
  }
  await evaluate("(()=>{let i=document.createElement('input');i.id='test-input';document.body.append(i);i.focus()})()");
  await press("Control","ControlLeft",17);
  await press("Shift","ShiftLeft",16);
  await press("o","KeyO",79);
  await wait(()=>evaluate("!!document.querySelector('dialog[open]')"));
  console.log("Legacy tapped Ctrl Shift O from input passed");
  await press("Escape","Escape",27);
  await wait(()=>evaluate("!document.querySelector('dialog[open]')"));
  await evaluate("(async()=>{const r=await fetch('/api/preferences/shortcuts').then(r=>r.json());r.shortcuts.search='Ctrl+Shift+O';const res=await fetch('/api/preferences/shortcuts',{method:'PUT',headers:{'Content-Type':'application/json','X-Cink-Request':'1'},body:JSON.stringify({shortcuts:r.shortcuts})});if(!res.ok)throw Error(await res.text())})()");
  await command("Page.navigate",{url:url+"/?ui=legacy#dashboard"});
  await wait(()=>evaluate("typeof ready!=='undefined' && ready && !!document.querySelector('.legacy-tools-trigger')"));
  await sleep(600);
  await command("Page.reload");
  await wait(()=>evaluate("typeof ready!=='undefined' && ready && !!document.querySelector('.legacy-tools-trigger')"));
  await sleep(800);
  await press("O","KeyO",79,10);
  await wait(()=>evaluate("!!document.querySelector('dialog[open]')"));
  console.log("Legacy held Ctrl+Shift+O passed");
  await press("Escape","Escape",27);
  await wait(()=>evaluate("!document.querySelector('dialog[open]')"));
  await evaluate("document.activeElement.blur()");
  await press("g","KeyG",71);
  await press("o","KeyO",79);
  await wait(()=>evaluate("location.hash==='#sync'"));
  await press("g","KeyG",71);
  await press("d","KeyD",68);
  await wait(()=>evaluate("location.hash==='#dashboard'"));
  console.log("Legacy G O and G D navigation passed");
  await evaluate("document.querySelector('.legacy-tools-trigger').click();document.querySelector('.legacy-config-action').click()");
  await wait(()=>evaluate("!!document.querySelector('dialog[open] [data-edit=search]')"));
  await evaluate("document.querySelector('[data-edit=search]').click()");
  await wait(()=>evaluate("!!document.querySelector('[data-capture]')"));
  await command("Input.dispatchKeyEvent",{type:"keyDown",key:"q",code:"KeyQ",windowsVirtualKeyCode:81});
  await press("d","KeyD",68);
  await command("Input.dispatchKeyEvent",{type:"keyUp",key:"q",code:"KeyQ",windowsVirtualKeyCode:81});
  await wait(()=>evaluate("document.querySelector('[data-capture]')?.value==='Q+D'"));
  await press("J","KeyJ",74,10);
  await wait(()=>evaluate("document.querySelector('[data-capture]')?.value==='Ctrl+Shift+J'"));
  await evaluate("document.querySelector('dialog[open] [data-cancel]').click();document.querySelector('dialog[open] [data-save]').closest('dialog').close()");
  await evaluate("(async()=>{const r=await fetch('/api/preferences/shortcuts').then(r=>r.json());r.shortcuts.search='Q+D';r.shortcuts.shortcuts='Q+S';const res=await fetch('/api/preferences/shortcuts',{method:'PUT',headers:{'Content-Type':'application/json','X-Cink-Request':'1'},body:JSON.stringify({shortcuts:r.shortcuts})});if(!res.ok)throw Error(await res.text())})()");
  await command("Page.reload");
  await wait(()=>evaluate("typeof ready!=='undefined' && ready && !!document.querySelector('.legacy-tools-trigger')"));
  await sleep(800);
  await evaluate("document.activeElement.blur()");
  await command("Input.dispatchKeyEvent",{type:"keyDown",key:"q",code:"KeyQ",windowsVirtualKeyCode:81});
  await press("d","KeyD",68);
  await wait(()=>evaluate("!!document.querySelector('dialog[open][aria-label=\"Search workspace\"]')"));
  await press("Escape","Escape",27);
  await wait(()=>evaluate("!document.querySelector('dialog[open]')"));
  await press("s","KeyS",83);
  await wait(()=>evaluate("!!document.querySelector('dialog[open][aria-label=\"Keyboard shortcuts\"]')"));
  await command("Input.dispatchKeyEvent",{type:"keyUp",key:"q",code:"KeyQ",windowsVirtualKeyCode:81});
  console.log("Legacy single-combination capture, replacement, and held Q+D / Q+S reuse passed");
} finally {
  await closeIsolatedBrowser(ws);
  await cleanupIsolatedRun(root,"cink-parity-",[edge,server]);
}
