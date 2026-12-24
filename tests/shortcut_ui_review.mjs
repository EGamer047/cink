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
await writeFile(join(media,"shortcut-fixture.txt"),"Disposable shortcut fixture");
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
  await wait(()=>evaluate("!!document.querySelector('dialog[open] .whats-new-content')"));
  assert.equal(await evaluate("!!document.querySelector('.cink-tour-popover')"),false,"Tour must wait for release dialog");
  const releaseButton=await evaluate("(()=>{const b=document.querySelector('dialog[open] .whats-new-footer button.primary'),r=b.getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2,clickable:b.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2))}})()");
  assert.equal(releaseButton.clickable,true,"Release dismissal must be mouse-accessible");
  await command("Input.dispatchMouseEvent",{type:"mousePressed",x:releaseButton.x,y:releaseButton.y,button:"left",clickCount:1});
  await command("Input.dispatchMouseEvent",{type:"mouseReleased",x:releaseButton.x,y:releaseButton.y,button:"left",clickCount:1});
  await wait(()=>evaluate("!document.querySelector('dialog[open]')"));

  const evidence=process.env.CINK_SHORTCUT_EVIDENCE_DIR||join(process.cwd(),"docs","mockups","shortcut-qa");await mkdir(evidence,{recursive:true});
  const click=async selector=>evaluate("document.querySelector("+JSON.stringify(selector)+").click()");
  const keyEvent=async(key,code=key,modifiers=0)=>{const windowsVirtualKeyCode=({Escape:27,Enter:13,ArrowDown:40,n:78})[key]||0;await command("Input.dispatchKeyEvent",{type:"keyDown",key,code,modifiers,windowsVirtualKeyCode});await command("Input.dispatchKeyEvent",{type:"keyUp",key,code,modifiers,windowsVirtualKeyCode})};
  const shot=async name=>{const r=await command("Page.captureScreenshot",{format:"png"});await writeFile(join(evidence,name+".png"),Buffer.from(r.data,"base64"))};
  await evaluate("(async()=>{const p=await fetch('/api/onboarding').then(r=>r.json());await fetch('/api/onboarding',{method:'PUT',headers:{'Content-Type':'application/json','X-Cink-Request':'1'},body:JSON.stringify({...p,disabled:true})})})()");
  if(await evaluate("!!document.querySelector('.cink-tour-popover')")){await evaluate("[...document.querySelectorAll('.cink-tour-skip')].find(b=>b.textContent==='Skip all').click()");await wait(()=>evaluate("!document.querySelector('.cink-tour-popover')"))}
  for(const width of [1440,900,390]){
    await command("Emulation.setDeviceMetricsOverride",{width,height:900,deviceScaleFactor:1,mobile:false});
    for(const theme of ["dark","light"]){
      await evaluate("localStorage.setItem('theme',"+JSON.stringify(theme)+");window.dispatchEvent(new Event('cink-theme-change'))");await sleep(300);
      await click(".header-tools-trigger");
      await wait(()=>evaluate("!document.querySelector('.header-tools-menu').hidden"));
      console.log("MENU",width,theme,await evaluate("(()=>{let m=document.querySelector('.header-tools-menu'),r=m.getBoundingClientRect();return {rect:[r.x,r.y,r.width,r.height],viewport:[innerWidth,innerHeight],focus:document.activeElement.textContent,items:[...m.querySelectorAll('button')].map(b=>b.textContent.trim())}})()"));
      await shot("menu-"+width+"-"+theme);
      await keyEvent("ArrowDown");console.log("ARROW",await evaluate("document.activeElement.textContent.trim()"));
      if(width===390){console.log("MOBILE CONFIG",await evaluate("getComputedStyle(document.querySelector('.shortcut-config-action')).display"));await keyEvent("Escape");continue;}
      await click(".shortcut-config-action");await wait(()=>evaluate("!!document.querySelector('.shortcut-dialog')"));
      console.log("DIALOG",width,theme,await evaluate("(()=>{let d=document.querySelector('dialog[open]'),r=d.getBoundingClientRect(),l=document.querySelector('.shortcut-list'),s=l.getBoundingClientRect();return {rect:[r.x,r.y,r.width,r.height],list:[s.x,s.y,s.width,s.height,l.scrollHeight],title:d.querySelector('h2')?.textContent,rows:document.querySelectorAll('.shortcut-row').length}})()"));
      await shot("dialog-"+width+"-"+theme);
      await keyEvent("Escape");await wait(()=>evaluate("!document.querySelector('.shortcut-dialog')"));
    }
  }
  await command("Emulation.setDeviceMetricsOverride",{width:1440,height:900,deviceScaleFactor:1,mobile:false});await sleep(400);
  await click(".header-tools-trigger");await click(".shortcut-config-action");
  await wait(()=>evaluate("!!document.querySelector('.shortcut-dialog')"));
  await click(".shortcut-edit");
  await wait(()=>evaluate("!!document.querySelector('#shortcut-capture-input')"));
  await keyEvent("n","KeyN");await keyEvent("Enter");
  console.log("CONFLICT",await evaluate("document.querySelector('.shortcut-error')?.textContent||'none'"));

  await keyEvent("Escape");await keyEvent("Escape");
  await wait(()=>evaluate("!document.querySelector('dialog[open]')"));
  await click(".header-tools-trigger");
  await click(".header-tools-menu .notice-anchor > button");
  await wait(()=>evaluate("!!document.querySelector('.notice-menu')"));
  await keyEvent("Escape");await wait(()=>evaluate("!document.querySelector('.notice-menu')"));
  if(await evaluate("!document.querySelector('.header-tools-menu').hidden"))await keyEvent("Escape");
  await click(".header-tools-trigger");
  await click(".header-tools-menu .cink-tour-help > button");
  await wait(()=>evaluate("!!document.querySelector('.cink-tour-menu')"));
  await keyEvent("Escape");await wait(()=>evaluate("!document.querySelector('.cink-tour-menu')"));
  if(await evaluate("!document.querySelector('.header-tools-menu').hidden"))await keyEvent("Escape");
  await click(".header-tools-trigger");
  const oldTheme=await evaluate("document.documentElement.dataset.cinkTheme");
  await evaluate("[...document.querySelectorAll('.header-tools-menu button')].find(b=>b.textContent.includes('Switch theme')).click()");
  await wait(()=>evaluate("document.documentElement.dataset.cinkTheme!=="+JSON.stringify(oldTheme)));
  await click(".header-tools-trigger");
  await evaluate("[...document.querySelectorAll('.header-tools-menu button')].find(b=>b.textContent.includes('User profile')).click()");
  await wait(()=>evaluate("location.pathname==='/ui/settings' && location.hash==='#profile'"));
  console.log("React nested notifications/tutorial, theme and profile passed.");
  await command("Page.navigate",{url:url+"/ui/files"});
  await wait(()=>evaluate("!!document.querySelector('[aria-label=\"Select shortcut-fixture.txt\"]')"));
  await click('[aria-label="Select shortcut-fixture.txt"]');
  await evaluate("document.activeElement.blur()");
  await keyEvent("a","KeyA");await keyEvent("i","KeyI");
  await wait(()=>evaluate("!!document.querySelector('dialog[open][aria-labelledby]') && document.querySelector('dialog[open]').textContent.includes('File properties')"));
  await keyEvent("Escape");await wait(()=>evaluate("!document.querySelector('dialog[open]')"));
  await evaluate("document.activeElement.blur()");
  await keyEvent("a","KeyA");await keyEvent("r","KeyR");
  await wait(()=>evaluate("!!document.querySelector('dialog[open]') && document.querySelector('dialog[open]').textContent.includes('Rename item')"));
  await keyEvent("Escape");await wait(()=>evaluate("!document.querySelector('dialog[open]')"));
  await evaluate("document.activeElement.blur()");
  await keyEvent("a","KeyA");await keyEvent("q","KeyQ");
  await wait(()=>evaluate("!document.querySelector('[aria-label=\"Select shortcut-fixture.txt\"]').checked"));
  await keyEvent("a","KeyA");await keyEvent("l","KeyL");
  await wait(()=>evaluate("document.querySelector('[aria-label=\"Select shortcut-fixture.txt\"]').checked"));
  console.log("React file selection, properties and rename shortcuts passed without modifying files.");
  await command("Page.navigate",{url:url+"/?ui=legacy#dashboard"});
  await wait(()=>evaluate("!!document.querySelector('.legacy-tools-trigger')"));
  await sleep(700);
  for(const width of [1440,900,390]) {
   await command("Emulation.setDeviceMetricsOverride",{width,height:900,deviceScaleFactor:1,mobile:false});await sleep(300);
   await click(".legacy-tools-trigger");await wait(()=>evaluate("!document.querySelector('.legacy-tools-menu').hidden"));
   console.log("LEGACY MENU",width,await evaluate("(()=>{let m=document.querySelector('.legacy-tools-menu'),r=m.getBoundingClientRect(),c=m.querySelector('.legacy-config-action');return {rect:[r.x,r.y,r.width,r.height],config:getComputedStyle(c).display,focus:document.activeElement.textContent}})()"));
   await shot("legacy-menu-"+width);
   if(width>600){
    await click(".legacy-config-action");await wait(()=>evaluate("!!document.querySelector('.legacy-shortcut-dialog[open]')"));
    await shot("legacy-dialog-"+width);await keyEvent("Escape");await wait(()=>evaluate("!document.querySelector('.legacy-shortcut-dialog[open]')"));
   }else await keyEvent("Escape");
  }
  await command("Emulation.setDeviceMetricsOverride",{width:1440,height:900,deviceScaleFactor:1,mobile:false});await sleep(400);
  await click(".legacy-tools-trigger");await click(".legacy-tools-menu #notification-button");
  await wait(()=>evaluate("!!document.querySelector('.notice-menu')"));
  await keyEvent("Escape");await wait(()=>evaluate("!document.querySelector('.notice-menu')"));
  if(await evaluate("!document.querySelector('.legacy-tools-menu').hidden"))await keyEvent("Escape");
  await click(".legacy-tools-trigger");
  await evaluate("[...document.querySelectorAll('.legacy-tools-menu button')].find(b=>b.textContent.includes('Tutorial & onboarding')).click()");
  await wait(()=>evaluate("!!document.querySelector('dialog[open][aria-label=\"Guided help\"]')"));
  await keyEvent("Escape");await wait(()=>evaluate("!document.querySelector('dialog[open]')"));
  await click(".legacy-tools-trigger");
  const oldLegacyTheme=await evaluate("document.documentElement.dataset.theme");
  await click(".legacy-tools-menu #theme");
  await wait(()=>evaluate("document.documentElement.dataset.theme!=="+JSON.stringify(oldLegacyTheme)));
  await click(".legacy-tools-trigger");await click(".legacy-tools-menu #profile-button");
  await wait(()=>evaluate("location.hash.includes('settings')"));
  console.log("Legacy nested notifications/help, theme and profile passed.");
  await command("Page.navigate",{url:url+"/?ui=legacy#files"});
  await wait(()=>evaluate("!!document.querySelector('[data-fm-select=\"shortcut-fixture.txt\"]')"));
  await sleep(700);
  await click('[data-fm-select="shortcut-fixture.txt"]');
  await evaluate("document.activeElement.blur()");
  await keyEvent("a","KeyA");await keyEvent("i","KeyI");
  try{await wait(()=>evaluate("!!document.querySelector('dialog[open] .fm-properties')"))}
  catch(error){console.log("Legacy file shortcut diagnostics",await evaluate("({selected:[...fmState.selected],dialogs:[...document.querySelectorAll('dialog[open]')].map(d=>d.outerHTML.slice(0,400)),text:document.body.innerText.slice(-1000)})"));throw error}
  await keyEvent("Escape");await wait(()=>evaluate("!document.querySelector('dialog[open]')"));
  await evaluate("document.activeElement.blur()");
  await keyEvent("a","KeyA");await keyEvent("r","KeyR");
  await wait(()=>evaluate("!!document.querySelector('dialog[open]') && document.querySelector('dialog[open]').textContent.includes('Rename item')"));
  await keyEvent("Escape");await wait(()=>evaluate("!document.querySelector('dialog[open]')"));
  await evaluate("document.activeElement.blur()");
  await keyEvent("a","KeyA");await keyEvent("q","KeyQ");
  await wait(()=>evaluate("!document.querySelector('[data-fm-select=\"shortcut-fixture.txt\"]').checked"));
  await keyEvent("a","KeyA");await keyEvent("l","KeyL");
  await wait(()=>evaluate("document.querySelector('[data-fm-select=\"shortcut-fixture.txt\"]').checked"));
  console.log("Legacy file selection, properties and rename shortcuts passed without modifying files.");
  console.log("UI review capture complete",evidence);

} finally {
  await closeIsolatedBrowser(ws);
  await cleanupIsolatedRun(root, "cink-react-smoke-", [edge, server]);
}
