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
    const timeout=new Promise((_,reject)=>{timer=setTimeout(()=>{pending.delete(id);reject(Error("Browser command timed out: "+method));},method==="Page.navigate"?30000:method==="Page.captureScreenshot"||method==="Runtime.evaluate"?20000:7000);});
    let reply;
    try { reply=await Promise.race([result,timeout]); } finally { clearTimeout(timer); }
    if(reply.error)throw Error(reply.error.message);
    return reply.result;
  }
  async function evaluate(expression) {
    let r;
    try { r=await command("Runtime.evaluate",{expression,returnByValue:true,awaitPromise:true}); }
    catch(e) { throw Error(e.message+" while evaluating "+expression.slice(0,180)); }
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
  assert.equal(await evaluate("!!document.querySelector('.cink-tour-popover')"),false,"Tour must wait for release dialog");
  const releaseButton=await evaluate("(()=>{const b=document.querySelector('dialog[open] .whats-new-footer button.primary'),r=b.getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2,clickable:b.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2))}})()");
  assert.equal(releaseButton.clickable,true,"Release dismissal must be mouse-accessible");
  await command("Input.dispatchMouseEvent",{type:"mousePressed",x:releaseButton.x,y:releaseButton.y,button:"left",clickCount:1});
  await command("Input.dispatchMouseEvent",{type:"mouseReleased",x:releaseButton.x,y:releaseButton.y,button:"left",clickCount:1});
  await wait(()=>evaluate("!document.querySelector('dialog[open]')"));
  if(process.env.CINK_TOUR_STARTUP){
    await evaluate("(async()=>{const p=await fetch('/api/onboarding').then(r=>r.json());const r=await fetch('/api/onboarding',{method:'PUT',headers:{'Content-Type':'application/json','X-Cink-Request':'1'},body:JSON.stringify({...p,disabled:false,seen:[]})});if(!r.ok)throw Error('Reset failed')})()");
    const script=await command("Page.addScriptToEvaluateOnNewDocument",{source:"new MutationObserver(()=>{if(document.querySelector('[data-tour=dashboard-intro]')&&window.__introAt===undefined)window.__introAt=performance.now();if(document.querySelector('.cink-tour-popover')&&window.__tourAt===undefined)window.__tourAt=performance.now()}).observe(document,{childList:true,subtree:true})"});
    await command("Page.navigate",{url:url+"/ui/dashboard"});
    await wait(()=>evaluate("typeof window.__tourAt==='number'"));
    const timing=await evaluate("({intro:window.__introAt,tour:window.__tourAt,delay:window.__tourAt-window.__introAt})");
    assert.ok(timing.delay<1500,"Automatic tour delayed after dashboard mounted: "+JSON.stringify(timing));
    console.log("Dashboard refresh onboarding:",timing);
    await command("Page.removeScriptToEvaluateOnNewDocument",{identifier:script.identifier});
    await command("Input.dispatchKeyEvent",{type:"keyDown",key:"Escape",code:"Escape",windowsVirtualKeyCode:27});
    await command("Input.dispatchKeyEvent",{type:"keyUp",key:"Escape",code:"Escape",windowsVirtualKeyCode:27});
    await wait(()=>evaluate("!document.querySelector('.cink-tour-popover') && !document.getElementById('root').inert"));
    await evaluate("window.dispatchEvent(new Event('focus'))");
    await sleep(800);
    assert.equal(await evaluate("!!document.querySelector('.cink-tour-popover')"),false,"Deferred tour must not restart after progress refresh");
    await openTools();
    await evaluate("document.querySelector('.cink-tour-help button').click()");

    await wait(()=>evaluate("!!document.querySelector('.cink-tour-popover')"));
    await evaluate("[...document.querySelectorAll('.cink-tour-skip')].find(b=>b.textContent==='Skip section').click()");
    await wait(()=>evaluate("!document.querySelector('.cink-tour-popover')"));
  }
  // Exercise the real Driver.js tours with disposable accounts and responsive viewports.
  for(const width of (process.env.CINK_TOUR_WIDTH?[Number(process.env.CINK_TOUR_WIDTH)]:[1440,390])) {
    await command("Emulation.setDeviceMetricsOverride",{width,height:900,deviceScaleFactor:1,mobile:false});
    for(const page of (process.env.CINK_TOUR_PAGE?[process.env.CINK_TOUR_PAGE]:["dashboard","sync","directories","sources","files","settings","users"])) {
      await command("Page.navigate",{url:url+"/ui/"+page});
      await wait(()=>evaluate("!!document.querySelector('.cink-tour-help button')"));
      // A first visit may already have started the tour.
      if(!await evaluate("!!document.querySelector('.cink-tour-popover')")) {
        await openTools();
        await evaluate("document.querySelector('.cink-tour-help button').click()");
        await wait(()=>evaluate("!!document.querySelector('.cink-tour-menu, .cink-tour-popover')"));
        if(await evaluate("!!document.querySelector('.cink-tour-menu') && !document.querySelector('.cink-tour-popover')"))
          await evaluate("document.querySelector('.cink-tour-menu button')?.click()");
      }
      await wait(()=>evaluate("!!document.querySelector('.cink-tour-popover')"));
      assert.equal(await evaluate("document.getElementById('root').inert"),true,"Workspace must be inert during tours");
      assert.equal(await evaluate("getComputedStyle(document.documentElement).overflow"),"hidden","Workspace scrolling must be locked during tours");
      assert.equal(await evaluate("getComputedStyle(document.querySelector('.cink-tour-popover .driver-popover-arrow'),'::after').content"),'""',"Tour arrows must have an inner border fill");
      if(width<=390){
        const before=await evaluate("({x:scrollX,y:scrollY})");
        await command("Input.dispatchMouseEvent",{type:"mouseWheel",x:10,y:10,deltaX:0,deltaY:600});
        await sleep(150);
        assert.deepEqual(await evaluate("({x:scrollX,y:scrollY})"),before,"Wheel must not move the workspace during tours");
      }
      if(page==="sources"){
        const empty=await evaluate("(()=>{const e=document.querySelector('.source-empty');if(!e)return null;const p=e.getBoundingClientRect(),i=e.querySelector('.source-icon').getBoundingClientRect(),b=e.querySelector('b').getBoundingClientRect(),s=e.querySelector('small').getBoundingClientRect();return {center:Math.abs((i.left+i.right-p.left-p.right)/2),ordered:i.bottom<=b.top&&b.bottom<=s.top,display:getComputedStyle(e).display}})()");
        assert.ok(empty&&empty.center<2&&empty.ordered&&empty.display==="grid","Empty source state must be centered and stacked");
      }
      if(page==="directories") {
        const point=await evaluate("(()=>{const r=document.querySelector('[data-tour=directory-create]').getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2}})()");
        await command("Input.dispatchMouseEvent",{type:"mousePressed",button:"left",clickCount:1,...point});
        await command("Input.dispatchMouseEvent",{type:"mouseReleased",button:"left",clickCount:1,...point});
        assert.equal(await evaluate("!!document.querySelector('dialog[open]')"),false,"Highlighted action opened a dialog during tour");
        assert.equal(await evaluate("(()=>{const b=document.querySelector('[data-tour=directory-create]');b.focus();return document.activeElement===b})()"),false,"Workspace action received focus during tour");
        assert.equal(await evaluate("!!document.querySelector('.cink-tour-popover')"),true);
      }
      let count=0;
      while(await evaluate("!!document.querySelector('.cink-tour-popover')")) {
        const expectedTours={directories:["How directories work","Saved directories","Edit or remove a directory","Mounted storage"],sources:["About sync sources","Add a sync source","Test and manage a source","Local storage"],files:["About the file manager","Choose storage","Browse and manage files","File table and selection","File actions and properties","Bulk operations"]};
        if(expectedTours[page]&&(page!=="sources"||count<2||await evaluate("!!document.querySelector('.source-actions')")===false)) {
          const title=await evaluate("document.querySelector('.cink-tour-popover .driver-popover-title').textContent");
          const expected=expectedTours[page];
          if(page==="sources"&&count===2&&title==="Test and manage a source"){}else assert.equal(title,expected[count],page+" tour order");
        }
        if(page==="sync") {
          const title=await evaluate("document.querySelector('.cink-tour-popover .driver-popover-title').textContent");
          assert.equal(title,["Welcome to sync operations","Create a sync job","Job creation wizard","Activity and recovery","Sync and manage actions"][count],"Sync tour order");
          if(count===2)assert.equal(await evaluate("!!document.querySelector('.cink-tour-actual-wizard .sync-guide')"),true,"Wizard must use the real guide");
          if(count===3)assert.equal(await evaluate("getComputedStyle(document.querySelector('.cink-tour-actual-wizard')).display"),"none","Wizard must close when leaving its step");
          if(count===4)assert.equal(await evaluate("document.querySelectorAll('.jobs-row .action-group').length>=2"),true,"Job row must include Sync and Manage");
          assert.equal(await evaluate("!!document.querySelector('dialog[open]')"),false,"Tour must not open a real job wizard");
        }
        if(page==="sources"&&count===2)assert.equal(await evaluate("!!document.querySelector('.source-row .source-grow') && !!document.querySelector('.source-row .source-actions')"),true,"Source tour must show the full row");
        if(page==="files"&&count>=3){
          assert.equal(await evaluate("!!document.querySelector('#file-manager .fm-status') && !!document.querySelector('#file-manager .fm-table-head')"),true,"File tour must show the real table and count");
          if(count===4)assert.equal(await evaluate("!!document.querySelector('#file-manager .fm-row .fm-menu-items')"),true,"Properties must appear in the table");
          if(count===5)assert.equal(await evaluate("!!document.querySelector('#file-manager .fm-row input:checked') && !!document.querySelector('#file-manager .fm-selection')"),true,"Bulk toolbar must appear with selected row");
        }
        if(page==="directories"&&count===2) {
          assert.equal(await evaluate("!!document.querySelector('[data-tour=directory-list] .directory-row[data-tour-example] button')"),true,"Example must use the directory grid row");
          await evaluate("document.querySelector('.cink-tour-popover .driver-popover-prev-btn').click()");
          await wait(()=>evaluate("document.querySelector('.cink-tour-popover .driver-popover-title')?.textContent==='Saved directories'"));
          await evaluate("document.querySelector('.cink-tour-popover .driver-popover-next-btn').click()");
          await wait(()=>evaluate("document.querySelector('.cink-tour-popover .driver-popover-title')?.textContent==='Edit or remove a directory'"));
        }
        if(page==="dashboard") {
          const title=await evaluate("document.querySelector('.cink-tour-popover .driver-popover-title').textContent");
          assert.equal(title,["Welcome to your dashboard","Activity and sync history","Workspace tools","Workspace navigation"][count],"Dashboard tour order");
        }
        if(page==="settings"){
          const title=await evaluate("document.querySelector('.cink-tour-popover .driver-popover-title').textContent");
          assert.equal(title,["Settings sections","Search settings","All Settings"][count],"Settings tour order");
        }
        const rect=await evaluate("(()=>{const r=document.querySelector('.cink-tour-popover').getBoundingClientRect();return {left:r.left,right:r.right,top:r.top,bottom:r.bottom,w:document.documentElement.clientWidth,h:document.documentElement.clientHeight}})()");
        assert.ok(rect.left>=8&&rect.right<=rect.w-8&&rect.top>=8&&rect.bottom<=rect.h-8,page+" tour clipped at "+width+": "+JSON.stringify(rect));
        assert.ok(await evaluate("!!document.querySelector('.cink-tour-skip')"));
        if(process.env.CINK_TOUR_CAPTURE_DIR && (count<1||process.env.CINK_TOUR_CAPTURE_ALL)) {
          await sleep(500);
          if(process.env.CINK_TOUR_DIAGNOSTICS) console.log(await evaluate("(()=>{const e=document.querySelector('.cink-tour-popover'),r=e.getBoundingClientRect(),p=e.parentElement,q=p.getBoundingClientRect(),c=getComputedStyle(e);return {rect:[r.x,r.y,r.width,r.height],parent:[q.x,q.y,q.width,q.height],viewport:[innerWidth,document.documentElement.clientWidth],style:e.getAttribute('style'),computed:[c.width,c.boxSizing,c.position,c.maxWidth]}})()"));
          await mkdir(process.env.CINK_TOUR_CAPTURE_DIR,{recursive:true});
          const shot=await command("Page.captureScreenshot",{format:"png"});
          await writeFile(join(process.env.CINK_TOUR_CAPTURE_DIR,page+"-"+width+"-step"+(count+1)+".png"),Buffer.from(shot.data,"base64"));
          await evaluate("window.__tourTheme=localStorage.getItem('theme');localStorage.setItem('theme','light');window.dispatchEvent(new Event('cink-theme-change'))");
          await sleep(300);
          const light=await command("Page.captureScreenshot",{format:"png"});
          await writeFile(join(process.env.CINK_TOUR_CAPTURE_DIR,page+"-"+width+"-light-step"+(count+1)+".png"),Buffer.from(light.data,"base64"));
          await evaluate("if(window.__tourTheme===null)localStorage.removeItem('theme');else localStorage.setItem('theme',window.__tourTheme);window.dispatchEvent(new Event('cink-theme-change'))");
        }
        await evaluate("document.querySelector('.cink-tour-popover .driver-popover-next-btn').click()");
        await sleep(500);
        if(++count>8)throw Error("Tour did not finish: "+page);
      }
      assert.ok(count>=2,page+" tour has too few steps");
      assert.equal(await evaluate("document.getElementById('root').inert"),false,"Workspace must be restored after tour");
      if(page==="sync"||page==="sources"){
        await openTools();
        await evaluate("(()=>{window.__tourStart=performance.now();const observer=new MutationObserver(()=>{if(document.querySelector('.cink-tour-popover')){window.__tourLatency=performance.now()-window.__tourStart;observer.disconnect()}});observer.observe(document.body,{childList:true,subtree:true});document.querySelector('.cink-tour-help button').click()})()");
        await wait(()=>evaluate("typeof window.__tourLatency==='number'"));
        const latency=await evaluate("window.__tourLatency");
        assert.ok(latency<1500,page+" tutorial replay took "+Math.round(latency)+" ms");
        assert.equal(await evaluate("document.querySelector('.cink-tour-popover .driver-popover-title').textContent"),page==="sync"?"Welcome to sync operations":"About sync sources");
        console.log(page+" tutorial replay:",Math.round(latency),"ms");
        if(page==="sync"){
          await command("Input.dispatchKeyEvent",{type:"keyDown",key:"Escape",code:"Escape",windowsVirtualKeyCode:27});
          await command("Input.dispatchKeyEvent",{type:"keyUp",key:"Escape",code:"Escape",windowsVirtualKeyCode:27});
          await wait(()=>evaluate("!document.querySelector('.cink-tour-popover') && !document.getElementById('root').inert"));
        }else await evaluate("[...document.querySelectorAll('.cink-tour-skip')].find(b=>b.textContent==='Skip section').click()");
        await wait(()=>evaluate("!document.querySelector('.cink-tour-popover')"));
      }
    }
  }
  if(!process.env.CINK_TOUR_PAGE){
  // Skip all persists across navigation and replay remains available.
  await command("Page.navigate",{url:url+"/ui/dashboard"});
  await wait(()=>evaluate("!!document.querySelector('.cink-tour-help button')"));
  await openTools();
  await evaluate("document.querySelector('.cink-tour-help button').click()");
  await wait(()=>evaluate("!!document.querySelector('.cink-tour-popover')"));
  await evaluate("[...document.querySelectorAll('.cink-tour-skip')].find(b=>b.textContent==='Skip all').click()");
  await wait(()=>evaluate("!document.querySelector('.cink-tour-popover')"));
  await wait(()=>evaluate("fetch('/api/onboarding').then(r=>r.json()).then(p=>p.disabled)"));
  await command("Page.navigate",{url:url+"/ui/users"});
  await wait(()=>evaluate("[...document.querySelectorAll('.users-actions button')].some(b=>b.textContent==='Reset onboarding')"));
  await evaluate("[...document.querySelectorAll('.users-actions button')].find(b=>b.textContent==='Reset onboarding').click()");
  await wait(()=>evaluate("!!document.querySelector('dialog[open] .users-confirm')"));
  await evaluate("[...document.querySelectorAll('dialog[open] button')].find(b=>b.textContent==='Reset onboarding').click()");
  await wait(()=>evaluate("location.pathname==='/ui/dashboard' && !!document.querySelector('.cink-tour-popover')"));
  await evaluate("[...document.querySelectorAll('.cink-tour-skip')].find(b=>b.textContent==='Skip all').click()");
  await wait(()=>evaluate("fetch('/api/onboarding').then(r=>r.json()).then(p=>p.disabled)"));
  }
  if(!process.env.CINK_ONBOARDING_ONLY){
  // Exercise the shortcut editor against this isolated account.
  await command("Emulation.setDeviceMetricsOverride",{width:1440,height:900,deviceScaleFactor:1,mobile:false});
  await command("Page.navigate",{url:url+"/ui/dashboard"});
  await wait(()=>evaluate("!!document.querySelector('.header-tools-trigger')"));
  await openTools();
  await wait(async()=>{
    if(await evaluate("!!document.querySelector('dialog[open] .shortcut-dialog')"))return true;
    await evaluate("(()=>{const b=document.querySelector('.shortcut-config-action');if(b&&document.querySelector('.header-tools-trigger')?.getAttribute('aria-expanded')!=='true')document.querySelector('.header-tools-trigger').click();b?.click()})()");
    return false;
  });
  await evaluate("[...document.querySelectorAll('.shortcut-edit')].find(b=>b.getAttribute('aria-label')==='Edit Global search').click()");
  await wait(()=>evaluate("document.activeElement===document.querySelector('#shortcut-capture-input') && !!document.activeElement"));
  await command("Page.bringToFront");
  await command("Emulation.setFocusEmulationEnabled",{enabled:true});
  await wait(()=>evaluate("document.hasFocus()"));
  await evaluate("window.__keys=[];for(const t of ['keydown','keyup','focus','blur'])window.addEventListener(t,e=>{const v=[t,e.key,e.code,e.target?.outerHTML?.slice(0,140),document.hasFocus()];setTimeout(()=>__keys.push([...v,e.defaultPrevented]),0)},true)");
  const captureFocus=await evaluate("({focus:document.hasFocus(),active:document.activeElement?.outerHTML.slice(0,150),dialogs:[...document.querySelectorAll('dialog[open]')].map(d=>d.className),tour:!!document.querySelector('.driver-active')})");
  assert.ok(captureFocus.focus&&!captureFocus.tour,"Shortcut editor must have page focus");
  async function keyEvent(type,key,code,vk,modifiers=0) {
    await command("Input.dispatchKeyEvent",{type,key,code,windowsVirtualKeyCode:vk,modifiers});
  }
  async function press(key,code,vk,mods=0) {
    await keyEvent("keyDown",key,code,vk,mods);await keyEvent("keyUp",key,code,vk,mods);
  }
  await keyEvent("keyDown","g","KeyG",71);
  await keyEvent("keyDown","d","KeyD",68);
  await keyEvent("keyUp","d","KeyD",68);await keyEvent("keyUp","g","KeyG",71);
  await wait(()=>evaluate("document.querySelector('#shortcut-capture-input')?.value==='G+D'"));
  await evaluate("document.querySelector('#shortcut-capture-input').dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true,cancelable:true}))");
  assert.ok(await evaluate("document.querySelector('.shortcut-error')?.textContent.includes('conflicts')"));
  await press("J","KeyJ",74,10);
  await wait(()=>evaluate("document.querySelector('#shortcut-capture-input')?.value==='Ctrl+Shift+J'"));
  await press("Enter","Enter",13);
  await wait(()=>evaluate("!document.querySelector('#shortcut-capture-input')"));
  await evaluate("[...document.querySelectorAll('.shortcut-footer button')].find(b=>b.textContent==='Save shortcuts').click()");
  await wait(()=>evaluate("!document.querySelector('dialog[open]')"));
  assert.equal(await evaluate("fetch('/api/preferences/shortcuts').then(r=>r.json()).then(r=>r.shortcuts.search)"),"Ctrl+Shift+J");
  // Wait for shortcut preferences to hydrate after navigation before dispatching keys.
  await command("Page.addScriptToEvaluateOnNewDocument",{source:"window.addEventListener('cink-form-bindings',()=>{window.__shortcutBindingsReady=true})"});
  await command("Page.navigate",{url:url+"/ui/dashboard"});
  await wait(()=>evaluate("!!document.querySelector('.header-tools-trigger')"));
  await wait(()=>evaluate("window.__shortcutBindingsReady===true"));
  await press("J","KeyJ",74,10);
  await wait(()=>evaluate("!!document.querySelector('dialog[open] .workspace-search')"));
  await evaluate("document.querySelector('dialog[open] > header button').click()");
  await openTools();
  await wait(async()=>{
    if(await evaluate("!!document.querySelector('dialog[open] .shortcut-dialog')"))return true;
    await evaluate("(()=>{const b=document.querySelector('.shortcut-config-action');if(b&&document.querySelector('.header-tools-trigger')?.getAttribute('aria-expanded')!=='true')document.querySelector('.header-tools-trigger').click();b?.click()})()");
    return false;
  });
  await evaluate("[...document.querySelectorAll('.shortcut-footer button')].find(b=>b.textContent==='Reset to default').click()");
  await wait(()=>evaluate("[...document.querySelectorAll('.shortcut-row')].find(r=>r.firstElementChild?.textContent==='Global search')?.querySelector('kbd')?.textContent==='V'"));
  await evaluate("[...document.querySelectorAll('.shortcut-footer button')].find(b=>b.textContent==='Save shortcuts').click()");
  await wait(()=>evaluate("!document.querySelector('dialog[open]')"));
  // A letter prefix remains held while successive actions navigate within React.
  const savedBindings=await evaluate("fetch('/api/preferences/shortcuts').then(r=>r.json())");
  const heldBindings={...savedBindings.shortcuts,dashboard:"S+1",sync:"S+2",directories:"S+3"};
  async function saveBindings(map) {
    const result=await evaluate("(async()=>{const r=await fetch('/api/preferences/shortcuts',{method:'PUT',headers:{'Content-Type':'application/json','X-Cink-Request':'1'},body:JSON.stringify({shortcuts:"+JSON.stringify(map)+"})});return r.ok})()");
    assert.ok(result,"Save isolated shortcut bindings");
  }
  await saveBindings(heldBindings);
  await command("Page.navigate",{url:url+"/ui/dashboard"});
  await wait(()=>evaluate("!!document.querySelector('.header-tools-trigger')"));
  await wait(()=>evaluate("fetch('/api/preferences/shortcuts').then(r=>r.json()).then(p=>p.shortcuts.sync==='S+2')"));
  await sleep(500);
  await evaluate("window.__shortcutDocumentMarker=true;document.activeElement?.blur()");
  await keyEvent("keyDown","s","KeyS",83);
  await wait(()=>evaluate("!document.querySelector('.cink-shortcut-helper')?.hidden"));
  assert.ok(await evaluate("document.querySelectorAll('.cink-shortcut-helper-choice').length>=3"));
  for(const [digit,route] of [["1","dashboard"],["2","sync"],["3","directories"]]) {
    await press(digit,"Digit"+digit,48+Number(digit));
    await wait(()=>evaluate("location.pathname==="+JSON.stringify("/ui/"+route)));
  }
  assert.ok(await evaluate("window.__shortcutDocumentMarker===true"));
  await keyEvent("keyUp","s","KeyS",83);
  await evaluate("history.back()");
  await wait(()=>evaluate("location.pathname==='/ui/sync'"));
  await evaluate("history.forward()");
  await wait(()=>evaluate("location.pathname==='/ui/directories'"));
  await saveBindings(savedBindings.shortcuts);
  // Default S actions belong to Settings and should not appear on Sources.
  await command("Page.navigate",{url:url+"/ui/sources"});
  await wait(()=>evaluate("location.pathname==='/ui/sources' && !!document.querySelector('.header-tools-trigger')"));
  await sleep(500);
  await evaluate("document.activeElement?.blur()");
  await keyEvent("keyDown","s","KeyS",83);
  await sleep(800);
  assert.ok(await evaluate("document.querySelector('.cink-shortcut-helper').hidden"));
  await keyEvent("keyUp","s","KeyS",83);
  await command("Page.navigate",{url:url+"/ui/settings"});
  await wait(()=>evaluate("location.pathname==='/ui/settings' && !!document.querySelector('.header-tools-trigger')"));
  await sleep(500);
  await evaluate("document.activeElement?.blur()");
  await keyEvent("keyDown","s","KeyS",83);
  await wait(()=>evaluate("!document.querySelector('.cink-shortcut-helper').hidden"));
  assert.ok(await evaluate("document.querySelector('.cink-shortcut-helper-prefix').textContent.includes('S +')"));
  await keyEvent("keyUp","s","KeyS",83);
  await command("Page.navigate",{url:url+"/ui/dashboard"});
  await wait(()=>evaluate("!!document.querySelector('.header-tools-trigger')"));
  // Real pointer events cover backdrop clicks and dragging out of a text field.
  await command("Emulation.setDeviceMetricsOverride",{width:1319,height:1135,deviceScaleFactor:1,mobile:false});
  async function checkBackdrop(page,button,title) {
    await command("Page.navigate",{url:url+"/ui/"+page});
    await wait(()=>evaluate("[...document.querySelectorAll('button')].some(b=>b.textContent.trim()==="+JSON.stringify(button)+")"));
    await evaluate("[...document.querySelectorAll('button')].find(b=>b.textContent.trim()==="+JSON.stringify(button)+").click()");
    try {await wait(()=>evaluate("document.querySelector('dialog[open]')?.textContent.includes("+JSON.stringify(title)+")"));}
    catch(e){console.error("Backdrop test",page,await evaluate("[...document.querySelectorAll('dialog')].map(d=>({open:d.open,html:d.outerHTML.slice(0,450)}))"),await evaluate("document.body.innerText.slice(-2000)"));throw e;}
    if(page!=="sync")assert.ok(await evaluate("(()=>{const d=document.querySelector('dialog[open]'),id=d.getAttribute('aria-labelledby');return !!id&&document.getElementById(id)?.textContent=== "+JSON.stringify(title)+"})()"),title+" needs an accessible name");
    const rect=await evaluate("(()=>{const d=document.querySelector('dialog[open]'),i=d.querySelector('input:not([type=checkbox])'),r=i.getBoundingClientRect(),b=d.getBoundingClientRect();return {x:r.x+12,y:r.y+r.height/2,left:r.left-b.left,right:b.right-r.right}})()");
    if(page==="users")assert.ok(Math.abs(rect.left-rect.right)<=2,"Unequal form padding: "+JSON.stringify(rect));
    const mouse=(type,x,y,buttons)=>command("Input.dispatchMouseEvent",{type,x,y,button:type==="mouseMoved"?"none":"left",buttons,clickCount:1});
    await mouse("mousePressed",2,2,1);await mouse("mouseReleased",2,2,0);
    assert.ok(await evaluate("!!document.querySelector('dialog[open]')"),title+" closed on backdrop");
    await mouse("mousePressed",rect.x,rect.y,1);await mouse("mouseMoved",2,2,1);await mouse("mouseReleased",2,2,0);
    assert.ok(await evaluate("!!document.querySelector('dialog[open]')"),title+" closed after drag");
    await evaluate("document.querySelector('dialog[open] button[aria-label^=Close]').click()");
    await wait(()=>evaluate("!document.querySelector('dialog[open]')"));
  }
  await checkBackdrop("sync","New sync job","New sync job");
  await checkBackdrop("directories","Add directory","Add directory");
  await checkBackdrop("sources","Add source","Add source");
  await checkBackdrop("users","Add user","Add user");
  assert.ok(await evaluate("(async()=>{const r=await fetch('/api/users',{method:'POST',headers:{'Content-Type':'application/json','X-Cink-Request':'1'},body:JSON.stringify({username:'smoke-managed-user',password:'isolated-test-password',role:'general'})});return r.ok})()"),"Create disposable user for account actions");
  await command("Page.navigate",{url:url+"/ui/users"});
  for(const label of ["Edit access","Reset password","Delete"]) {
    await wait(()=>evaluate("[...document.querySelectorAll('.users-actions button')].some(b=>b.textContent.trim()==="+JSON.stringify(label)+")"));
    await evaluate("[...document.querySelectorAll('.users-actions button')].find(b=>b.textContent.trim()==="+JSON.stringify(label)+").click()");
    await wait(()=>evaluate("!!document.querySelector('dialog[open] .users-form')"));
    const edges=await evaluate("(()=>{const d=document.querySelector('dialog[open]'),f=d.querySelector('.users-form'),a=d.getBoundingClientRect(),b=f.getBoundingClientRect();return [b.left-a.left,a.right-b.right]})()");
    assert.ok(Math.abs(edges[0]-edges[1])<=2,label+" unequal padding: "+edges);
    await evaluate("document.querySelector('dialog[open] button[aria-label^=Close]').click()");
    await wait(()=>evaluate("!document.querySelector('dialog[open]')"));
  }
  // A stale deployment can leave a lazy page chunk unavailable.
  await command("Network.enable");
  await command("Network.setCacheDisabled",{cacheDisabled:true});
  await command("Network.setBlockedURLs",{urls:["*settings-*.js"]});
  await command("Page.navigate",{url:url+"/ui/settings"});
  await wait(()=>evaluate("document.querySelector('[role=alert]')?.textContent.includes('This page could not be loaded')"));
  assert.ok(await evaluate("[...document.querySelectorAll('button')].some(b=>b.textContent.includes('Reload page'))"));
  await command("Network.setBlockedURLs",{urls:[]});
  await command("Page.navigate",{url:url+"/ui/settings"});
  await wait(()=>evaluate("document.body.innerText.includes('Settings') && !document.querySelector('[role=alert]')"));
  await command("Network.setBlockedURLs",{urls:["*/ui-config.json"]});
  await command("Page.navigate",{url:url+"/ui/dashboard"});
  await wait(()=>evaluate("!!document.querySelector('[role=alert]') && [...document.querySelectorAll('button')].some(b=>b.textContent==='Reload page')"));
  await command("Network.setBlockedURLs",{urls:[]});
  await command("Page.navigate",{url:url+"/ui/dashboard"});
  await wait(()=>evaluate("document.body.innerText.includes('Sync overview')"));
  await command("Network.setBlockedURLs",{urls:["*/ui-assets/assets/index-*.js"]});
  await command("Page.navigate",{url:url+"/ui/dashboard"});
  await wait(()=>evaluate("document.querySelector('[role=status]')?.textContent.includes('Cink Stor is loading') && !!document.querySelector('#root a')"));
  await command("Network.setBlockedURLs",{urls:[]});
  await command("Page.reload",{ignoreCache:true});
  await wait(()=>evaluate("document.body.innerText.includes('Sync overview')"));
  await command("Page.navigate",{url:url+"/ui/settings#general"});
  await wait(()=>evaluate("[...document.querySelectorAll('button')].some(b=>b.textContent==='Save general settings')"));
  await command("Network.setBlockedURLs",{urls:["*/api/settings/general"]});
  await evaluate("[...document.querySelectorAll('button')].find(b=>b.textContent==='Save general settings').click()");
  await wait(()=>evaluate("!!document.querySelector('[role=alert]') && document.body.innerText.includes('Save general settings')"));
  await command("Network.setBlockedURLs",{urls:[]});
  await command("Page.navigate",{url:url+"/ui/dashboard"});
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
  await wait(()=>evaluate("!!document.querySelector('[aria-label=\"Job name\"]')"));
  assert.equal(await evaluate("document.querySelectorAll('.guide-steps button').length"),3);
  assert.equal(await evaluate("(()=>{const i=document.querySelector('.guide-mode input');return i.getBoundingClientRect().width<=20})()"),true);
  if(process.env.CINK_AUDIT_CAPTURE_DIR){
    await mkdir(process.env.CINK_AUDIT_CAPTURE_DIR,{recursive:true});
    const shot=await command("Page.captureScreenshot",{format:"png"});
    await writeFile(join(process.env.CINK_AUDIT_CAPTURE_DIR,"job-guide.png"),Buffer.from(shot.data,"base64"));
  }
  await evaluate("(()=>{const i=document.querySelector('[aria-label=\"Job name\"]');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(i,'Smoke job');i.dispatchEvent(new Event('input',{bubbles:true}));})()");
  await evaluate("[...document.querySelectorAll('.guide-mode')].find(l=>l.textContent.includes('Two-way')).querySelector('input').click()");
  await evaluate("[...document.querySelectorAll('dialog[open] button')].find(b=>b.textContent==='Next').click()");
  await wait(()=>evaluate("!!document.querySelector('[aria-label=\"Location A\"]')"));
  assert.equal(await evaluate("document.querySelector('.conflict-policy-control select')?.value"),"location_a");
  await evaluate("document.querySelector('.conflict-policy-control select').value='newest';document.querySelector('.conflict-policy-control select').dispatchEvent(new Event('change',{bubbles:true}))");
  assert.equal(await evaluate("document.querySelector('.conflict-policy-control select')?.value"),"newest");
  await evaluate("[...document.querySelectorAll('dialog[open] button')].find(b=>b.textContent==='Back').click()");
  await wait(()=>evaluate("!!document.querySelector('.guide-mode')"));
  await evaluate("[...document.querySelectorAll('.guide-mode')].find(l=>l.textContent.includes('Copy')).querySelector('input').click()");
  await evaluate("[...document.querySelectorAll('dialog[open] button')].find(b=>b.textContent==='Next').click()");
  await wait(()=>evaluate("!!document.querySelector('[aria-label=\"Source directory\"]')"));
  assert.equal(await evaluate("document.querySelector('.guide-verify input')?.checked"),true,"Guided transfer verification defaults on");
  await evaluate("document.querySelector('.guide-verify input').click()");
  assert.equal(await evaluate("document.querySelector('.guide-verify input')?.checked"),false,"Guided verification can be disabled");
  const chevron=await evaluate("(()=>{const b=document.querySelector('[aria-label=\"Source directory\"]'),a=b.getBoundingClientRect(),s=b.querySelector('.directory-chevron').getBoundingClientRect();return Math.abs((a.top+a.bottom-s.top-s.bottom)/2)})()");
  assert.ok(chevron<=2,"Directory chevron is vertically centered: "+chevron);
  for(const [label,name] of [["Source directory","source"],["Destination directory","destination"]]){
    await evaluate("document.querySelector("+JSON.stringify('[aria-label="'+label+'"]')+").click()");
    try { await wait(()=>evaluate("[...document.querySelectorAll('.directory-options-list button')].some(b=>b.querySelector('b')?.textContent==="+JSON.stringify(name)+")")); } catch(e) { console.error("Directory picker state",label,name,await evaluate("document.querySelector('dialog[open]')?.innerText"),await evaluate("Promise.all(['/api/mounts','/api/directories'].map(p=>fetch(p).then(r=>r.json())))"));throw e; }
    await evaluate("[...document.querySelectorAll('.directory-options-list button')].find(b=>b.querySelector('b')?.textContent==="+JSON.stringify(name)+").click()");
  }
  await evaluate("[...document.querySelectorAll('dialog[open] button')].find(b=>b.textContent==='Next').click()");
  await wait(()=>evaluate("[...document.querySelectorAll('dialog[open] button')].some(b=>b.textContent==='Save job')"));
  assert.equal(await evaluate("document.querySelector('[aria-current=step]')?.textContent.includes('Review')"),true);
  await evaluate("document.querySelector('.guide-steps button').click()");
  await wait(()=>evaluate("!!document.querySelector('[aria-label=\"Job name\"]')"));
  await evaluate("document.querySelectorAll('.guide-steps button')[2].click()");
  await wait(()=>evaluate("[...document.querySelectorAll('dialog[open] button')].some(b=>b.textContent==='Save job')"));
  await evaluate("[...document.querySelectorAll('dialog[open] button')].find(b=>b.textContent==='Advanced setting').click()");
  await wait(()=>evaluate("!!document.querySelector('[aria-label=\"Sync job name\"]')"));
  assert.equal(await evaluate("[...document.querySelectorAll('label.switch')].find(l=>l.textContent.includes('Verify transferred files'))?.querySelector('input').checked"),false,"Advanced form preserves guided verification");
  await evaluate("(()=>{const input=document.querySelector('[aria-label=\"Sync job name\"]');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,'Smoke job');input.dispatchEvent(new Event('input',{bubbles:true}));})()");
  for(const [label,name] of [["Source directory","source"],["Destination directory","destination"]]){
    await wait(()=>evaluate("!!document.querySelector("+JSON.stringify('[aria-label="'+label+'"]')+")"));
    await evaluate("document.querySelector("+JSON.stringify('[aria-label="'+label+'"]')+").click()");
    try { await wait(()=>evaluate("[...document.querySelectorAll('.directory-options-list button')].some(b=>b.querySelector('b')?.textContent==="+JSON.stringify(name)+")")); } catch(e) { console.error("Directory picker state",label,name,await evaluate("document.querySelector('dialog[open]')?.innerText"),await evaluate("Promise.all(['/api/mounts','/api/directories'].map(p=>fetch(p).then(r=>r.json())))"));throw e; }
    await evaluate("[...document.querySelectorAll('.directory-options-list button')].find(b=>b.querySelector('b')?.textContent==="+JSON.stringify(name)+").click()");
  }
  await evaluate("[...document.querySelectorAll('button')].find(b=>b.textContent==='Save as template').click()");
  await wait(()=>evaluate("!!document.querySelector('dialog.react-modal[open] .template-dialog-form')"));
  await evaluate("(()=>{const f=document.querySelector('.template-dialog-form'),i=f.querySelector('input');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(i,'Smoke template');i.dispatchEvent(new Event('input',{bubbles:true}));f.requestSubmit()})()");
  await wait(()=>evaluate("!document.querySelector('dialog.react-modal[open]')"));
  await wait(()=>evaluate("document.querySelector('.toast-item')?.textContent.includes('Template saved.')"));
  await evaluate("[...document.querySelectorAll('button')].find(b=>b.textContent==='Save sync job').click()");
  try {await wait(async()=>{const jobs=await evaluate("fetch('/api/jobs').then(r=>r.json())");return jobs.some(j=>j.name==="Smoke job");});}
  catch(e){console.error("Sync form state:",await evaluate("document.body.innerText.slice(-2500)"));throw e;}
  await wait(()=>evaluate("!document.querySelector('dialog[open]')"));
  // Analysis only, against the isolated fixture, supplies history without transferring files.
  await evaluate("(async()=>{const jobs=await (await fetch('/api/jobs')).json(),j=jobs.find(j=>j.name==='Smoke job');const r=await fetch('/api/jobs/'+j.id+'/run?analyze=true',{method:'POST',headers:{'X-Cink-Request':'1'}});if(!r.ok)throw Error('Analysis failed')})()");
  const smokeId=await evaluate("fetch('/api/jobs').then(r=>r.json()).then(j=>j.find(x=>x.name==='Smoke job').id)");
  try { await wait(async()=>{const rows=await evaluate("fetch('/api/runs?job_id="+smokeId+"').then(r=>r.json())");return Array.isArray(rows) && rows.some(r=>!['running','queued','pending'].includes(r.status));}); }
  catch(e){console.error("Analysis history:",await evaluate("fetch('/api/runs?job_id="+smokeId+"').then(r=>r.json())"));throw e;}
  await wait(()=>evaluate("!document.querySelector('.sync-editor-dialog[open]')"));
  await evaluate("window.__previousDocument=true");
  await command("Page.navigate",{url:url+"/ui/sync?job="+encodeURIComponent(smokeId)});
  try{
    await wait(()=>evaluate("!window.__previousDocument && !!document.querySelector('.job-detail-dialog[open] .operations-tools summary')"));
  }catch(e){
    console.error("Job detail state:",await evaluate("({path:location.pathname,search:location.search,ready:document.readyState,dialogs:Array.from(document.querySelectorAll('dialog')).map(d=>({open:d.open,cls:d.className})),jobs:document.querySelectorAll('.jobs-row').length})"));
    throw e;
  }
  await evaluate("[...document.querySelectorAll('.job-detail-dialog summary')].find(s=>s.textContent==='Job notifications').click()");
  await wait(()=>evaluate("!!document.querySelector('.job-detail-dialog details[open] input[type=checkbox]:not(:disabled)')"));
  await evaluate("[...document.querySelectorAll('.job-detail-dialog details')].find(d=>d.querySelector('summary')?.textContent==='Job notifications').querySelector('input').click()");
  await wait(()=>evaluate("fetch('/api/jobs/"+smokeId+"/notifications').then(r=>r.json()).then(r=>Array.isArray(r.types))"));
  await wait(()=>evaluate("!!document.querySelector('.job-detail-dialog .job-notice-events input:not(:disabled)') && !document.querySelector('.wait-dialog[open]')"));
  await evaluate("(()=>{window.__smokeFetch=window.fetch;window.fetch=(input,init)=>String(input).includes('/notifications')&&init?.method==='PUT'?Promise.reject(Error('Simulated network failure')):window.__smokeFetch(input,init)})()");
  await evaluate("[...document.querySelectorAll('.job-detail-dialog details')].find(d=>d.querySelector('summary')?.textContent==='Job notifications').querySelectorAll('input')[1].click()");
  await wait(()=>evaluate("!!document.querySelector('.job-detail-dialog [role=alert]')"));
  assert.equal(await evaluate("[...document.querySelectorAll('.job-detail-dialog details')].find(d=>d.querySelector('summary')?.textContent==='Job notifications').querySelectorAll('input')[1].checked"),false);
  await evaluate("window.fetch=window.__smokeFetch;delete window.__smokeFetch");
  await evaluate("[...document.querySelectorAll('.job-detail-dialog summary')].find(s=>s.textContent==='Configuration history').click()");
  await wait(()=>evaluate("document.querySelector('.job-detail-dialog details[open]') && document.body.innerText.includes('No recorded changes yet.')"));
  await evaluate("[...document.querySelectorAll('.job-detail-dialog button')].find(b=>b.textContent==='Run log').click()");
  await wait(()=>evaluate("!!document.querySelector('dialog[open] .run-log-dialog-content select, dialog[open] .run-log-dialog-content details')"));
  await evaluate("document.querySelector('dialog.react-modal[open] button[aria-label=\"Close dialog\"]').click()");
  await wait(()=>evaluate("!document.querySelector('dialog.react-modal[open]')"));
  await evaluate("document.querySelector('.job-detail-dialog [data-action=edit]').click()");
  await wait(()=>evaluate("!document.querySelector('.job-detail-dialog[open]')"));
  await wait(()=>evaluate("!!document.querySelector('[aria-label=\"Sync job name\"]')"));
  try {
  await wait(()=>evaluate("document.querySelector('.sync-editor-dialog [aria-label=\"Source directory\"] b')?.textContent==='source' && document.querySelector('.sync-editor-dialog [aria-label=\"Destination directory\"] b')?.textContent==='destination'"));
  } catch(e) {
    console.error("Edit directory controls:",await evaluate("Array.from(document.querySelectorAll('.sync-editor-dialog .directory-picker > button')).map(b=>({label:b.getAttribute('aria-label'),name:b.querySelector('b')?.textContent,expanded:b.getAttribute('aria-expanded')}))"));
    console.error("Edit mode:",await evaluate("Array.from(document.querySelectorAll('.sync-editor-dialog input[type=radio]')).map(i=>({name:i.name,checked:i.checked}))"));
    throw e;
  }
  await evaluate("(()=>{const i=document.querySelector('[aria-label=\"Sync job name\"]');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(i,'Smoke job updated');i.dispatchEvent(new Event('input',{bubbles:true}));})()");
  await evaluate("[...document.querySelectorAll('button')].find(b=>b.textContent==='Save sync job').click()");
  try{await wait(()=>evaluate("fetch('/api/jobs').then(r=>r.json()).then(j=>j.some(x=>x.id==="+JSON.stringify(smokeId)+"&&x.name==='Smoke job updated'))"));}
  catch(e){console.error("Edit form state:",await evaluate("[...document.querySelectorAll('dialog[open]')].map(d=>d.innerText.slice(-3000))"));throw e;}
  await wait(()=>evaluate("!document.querySelector('.sync-editor-dialog[open]')"));
  await evaluate("window.__previousDocument=true");
  await command("Page.navigate",{url:url+"/ui/sync?job="+encodeURIComponent(smokeId)});
  try{
    await wait(()=>evaluate("!window.__previousDocument && !!document.querySelector('.job-detail-dialog[open] .operations-tools summary')"));
  }catch(e){
    console.error("Job detail state:",await evaluate("({path:location.pathname,search:location.search,ready:document.readyState,dialogs:Array.from(document.querySelectorAll('dialog')).map(d=>({open:d.open,cls:d.className})),jobs:document.querySelectorAll('.jobs-row').length})"));
    throw e;
  }
  await evaluate("[...document.querySelectorAll('.job-detail-dialog summary')].find(s=>s.textContent==='Configuration history').click()");
  await wait(()=>evaluate("!!document.querySelector('.revision-entry .revision-change')"));
  await evaluate("document.querySelector('.job-detail-dialog button[aria-label=Close]').click()");
  await wait(()=>evaluate("!document.querySelector('.job-detail-dialog[open]')"));
  // Closing the detail dialog removes the query string. An explicit reload
  // guarantees a fresh document when the browser is already at /ui/sync.
  await evaluate("window.__previousDocument=true");
  await command("Page.reload",{ignoreCache:true});
  await wait(()=>evaluate("!window.__previousDocument && document.readyState==='complete' && [...document.querySelectorAll('button')].some(b=>b.textContent==='New sync job')"));
  await evaluate("[...document.querySelectorAll('button')].find(b=>b.textContent==='New sync job').click()");
  try{
    await wait(()=>evaluate("!!document.querySelector('dialog.react-modal select')"));
    await wait(()=>evaluate("Array.from(document.querySelector('dialog.react-modal select')?.options||[]).some(o=>o.textContent==='Smoke template')"));
  }catch(e){console.error("Template wizard state:",await evaluate("({dialogs:[...document.querySelectorAll('dialog')].map(d=>[d.open,d.innerText.slice(0,1800)]),body:document.body.innerText.slice(-1000)})"),await evaluate("fetch('/api/operations/templates').then(r=>r.json()).then(t=>t.map(x=>x.name))"));throw e;}
  await wait(()=>evaluate("!!document.querySelector('dialog.react-modal select:not(:disabled)')"));
  await evaluate("(()=>{const s=document.querySelector('dialog.react-modal select');s.value=Array.from(s.options).find(o=>o.textContent==='Smoke template').value;s.dispatchEvent(new Event('change',{bubbles:true}));})()");
  try { await wait(()=>evaluate("[...document.querySelectorAll('dialog.react-modal select')].some(s=>s.selectedOptions[0]?.textContent==='Smoke template')")); }
  catch(e){console.error("Template selection:",await evaluate("[...document.querySelectorAll('dialog[open]')].map(d=>d.innerText.slice(0,1500))"));throw e;}
  await evaluate("(()=>{const i=document.querySelector('[aria-label=\"Job name\"]');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(i,'Template smoke job');i.dispatchEvent(new Event('input',{bubbles:true}));})()");
  await evaluate("[...document.querySelectorAll('dialog.react-modal[open] button')].find(b=>b.textContent==='Next').click()");
  await wait(()=>evaluate("!!document.querySelector('[aria-label=\"Source directory\"]')"));
  assert.equal(await evaluate("document.querySelector('[aria-label=\"Source directory\"]').querySelector('b')?.textContent"),"source");
  assert.equal(await evaluate("document.querySelector('[aria-label=\"Destination directory\"]').querySelector('b')?.textContent"),"destination");
  await evaluate("document.querySelector('.guide-steps button').click()");
  await wait(()=>evaluate("!!document.querySelector('[aria-label=\"Delete selected template\"]')"));
  await evaluate("document.querySelector('[aria-label=\"Delete selected template\"]').click()");
  await wait(()=>evaluate("[...document.querySelectorAll('dialog[open] button')].some(b=>b.textContent==='Delete template')"));
  await evaluate("[...document.querySelectorAll('dialog[open] button')].filter(b=>b.textContent==='Cancel').at(-1).click()");
  assert.equal(await evaluate("document.querySelector('dialog.react-modal select')?.selectedOptions[0]?.textContent"),"Smoke template");
  await evaluate("document.querySelector('[aria-label=\"Delete selected template\"]').click()");
  await wait(()=>evaluate("[...document.querySelectorAll('dialog[open] button')].some(b=>b.textContent==='Delete template')"));
  await evaluate("[...document.querySelectorAll('dialog[open] button')].find(b=>b.textContent==='Delete template').click()");
  await wait(()=>evaluate("!document.querySelector('[aria-label=\"Delete selected template\"]')"));
  await evaluate("document.querySelector('dialog.react-modal[open] button[aria-label=\"Close dialog\"]').click()");
  await command("Page.navigate",{url:url+"/ui/dashboard"});
  await wait(()=>evaluate("!!document.querySelector('#network-chart [data-chart-tip]')"));
  await evaluate("(async()=>{const h={'Content-Type':'application/json','X-Cink-Request':'1'},m=(await (await fetch('/api/mounts')).json())[0];for(let i=0;i<6;i++){const r=await fetch('/api/directories',{method:'POST',headers:h,body:JSON.stringify({name:'Scroll fixture '+i,mount:m.id,path:'scroll-'+i})});if(!r.ok)throw Error('Scroll fixture failed')}})()");
  for(const width of [543,390,360]){
    await command("Emulation.setDeviceMetricsOverride",{width,height:850,deviceScaleFactor:1,mobile:false});
    await openTools();
    const search=await evaluate("(()=>{const b=document.querySelector('[aria-label=\"Global search\"]'),r=b.getBoundingClientRect();return {left:r.left,right:r.right,width:r.width}})()");
    assert.ok(search.width>=28&&search.left>=0&&search.right<=width,"Search outside viewport at "+width+": "+JSON.stringify(search));
  }
  await openTools();
  await evaluate("document.querySelector('[aria-label=\"Global search\"]').click()");
  await wait(()=>evaluate("!!document.querySelector('dialog[open] input[type=search]')"));
  await evaluate("(()=>{const i=document.querySelector('dialog[open] input[type=search]');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(i,'Scroll fixture');i.dispatchEvent(new Event('input',{bubbles:true}))})()");
  await wait(()=>evaluate("document.querySelectorAll('#search-group-directory li').length>=6"));
  const scroll=await evaluate("(()=>{const l=document.querySelector('#search-group-directory');l.scrollTop=100;return {height:l.clientHeight,content:l.scrollHeight,top:l.scrollTop,overflow:getComputedStyle(l).overflowY}})()");
  assert.ok(scroll.content>scroll.height&&scroll.top>0&&scroll.overflow==='auto',"Directory results do not scroll: "+JSON.stringify(scroll));
  await evaluate("document.querySelector('dialog[open] button[aria-label=\"Close dialog\"]').click()");
  await command("Emulation.setDeviceMetricsOverride",{width:1319,height:1135,deviceScaleFactor:1,mobile:false});
  await openTools();
  await evaluate("document.querySelector('[aria-label=\"Global search\"]').click()");
  await wait(()=>evaluate("!!document.querySelector('dialog[open] input[type=search]')"));
  await evaluate("(()=>{const i=document.querySelector('dialog[open] input[type=search]');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(i,'Smoke job');i.dispatchEvent(new Event('input',{bubbles:true}));})()");
  await wait(()=>evaluate("document.querySelector('dialog[open] a')?.textContent.includes('Smoke job')"));
  await evaluate("document.querySelector('.search-group[data-kind=job] .search-group-heading').click()");
  assert.equal(await evaluate("document.querySelector('.search-group[data-kind=job] ul').hidden"),true);
  await evaluate("document.querySelector('.search-group[data-kind=job] .search-group-heading').click()");
  assert.equal(await evaluate("document.querySelector('.search-group[data-kind=job] ul').hidden"),false);
  await evaluate("document.querySelector('dialog[open] button[aria-label=\"Close dialog\"]').click()");
  assert.equal(await evaluate("!!document.querySelector('.dashboard-operations [aria-label=\"History\"]')"),false);
  await evaluate("document.querySelector('.dashboard-operations [aria-label=\"Activity center\"]').click()");
  await wait(()=>evaluate("!!document.querySelector('dialog[open] .activity-history')"));
  assert.equal(await evaluate("document.querySelectorAll('.activity-summaries > *').length"),3);
  await wait(()=>evaluate("!!document.querySelector('.activity-table tbody tr')"));
  await evaluate("(()=>{const s=document.querySelector('.activity-history select');s.value='analyzed';s.dispatchEvent(new Event('change',{bubbles:true}));})()");
  await wait(()=>evaluate("!!document.querySelector('.activity-table tbody tr') && [...document.querySelectorAll('.activity-badge')].every(b=>b.dataset.status==='analyzed')"));
  await evaluate("document.querySelector('dialog[open] button[aria-label=\"Close dialog\"]').click()");
  assert.ok(await evaluate("!!document.querySelector('#network-chart svg path[stroke]')"));
  await command("Page.navigate",{url:url+"/ui/settings#app-details"});
  await wait(()=>evaluate("[...document.querySelectorAll('button')].some(b=>b.textContent==='Run diagnostics')"));
  // Exercise update states without contacting the public registry.
  await evaluate(`(()=>{window.cinkOriginalFetch=window.fetch;window.cinkUpdateResponse={installed:"1.0.7.8.1",latest:"1.0.7.9",update_available:true,image:"ghcr.io/egamer047/cink@sha256:"+"a".repeat(64)};window.fetch=(url,options)=>String(url).includes("/settings/check-updates")?Promise.resolve(new Response(JSON.stringify(window.cinkUpdateResponse),{status:200,headers:{"Content-Type":"application/json"}})):window.cinkOriginalFetch(url,options)})()`);
  await evaluate("[...document.querySelectorAll('button')].find(b=>b.textContent==='Check for updates').click()");
  await wait(()=>evaluate("document.querySelector('.app-details-cards')?.textContent.includes('Verified release image')"));
  assert.ok(await evaluate("document.querySelector('.app-details-cards').textContent.includes('ghcr.io/egamer047/cink:latest')"));
  await evaluate("window.cinkUpdateResponse={installed:'1.0.7.8.1',latest:'1.0.7.8.1',update_available:false,image:null};[...document.querySelectorAll('button')].find(b=>b.textContent==='Check for updates').click()");
  await wait(()=>evaluate("document.querySelector('.app-details-cards')?.textContent.includes('No newer release available')"));
  await evaluate("window.fetch=window.cinkOriginalFetch;delete window.cinkOriginalFetch;delete window.cinkUpdateResponse");
  const diagnosticCount=await evaluate("document.querySelectorAll('.diagnostic-grid .feature-status').length");
  await evaluate("[...document.querySelectorAll('button')].find(b=>b.textContent==='Run diagnostics').click()");
  await wait(()=>evaluate("[...document.querySelectorAll('.diagnostic-grid')].some(g=>g.textContent.includes('Healthy'))"));
  assert.equal(await evaluate("document.querySelectorAll('.diagnostic-grid .feature-status').length"),diagnosticCount);
  await evaluate("(()=>{const f=document.querySelector('.automation-token-form'),set=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set;for(const [i,v] of [[f.querySelector('input:not([type])'),'Smoke token'],[f.querySelector('input[type=password]'),'isolated-test-password']]){set.call(i,v);i.dispatchEvent(new Event('input',{bubbles:true}));}f.requestSubmit()})()");
  await wait(()=>evaluate("!!document.querySelector('.token-row') && document.querySelector('.token-row').textContent.includes('Smoke token')"));
  await evaluate("document.querySelector('.token-row summary').click()");
  await evaluate("[...document.querySelectorAll('.token-row button')].find(b=>b.textContent==='Confirm revoke').click()");
  await wait(()=>evaluate("!document.querySelector('.token-row')"));
  await command("Page.navigate",{url:url+"/ui/dashboard"});
  await wait(()=>evaluate("!!document.querySelector('#network-chart [data-chart-tip]')"));
  await evaluate("document.querySelector('#network-chart [data-chart-tip]').dispatchEvent(new PointerEvent('pointermove',{bubbles:true,clientX:400,clientY:300}))");
  await wait(()=>evaluate("document.querySelector('[role=tooltip]')?.textContent.includes('/s')"));
  await evaluate("document.activeElement.blur()");
  await command("Page.navigate",{url:url+"/ui/settings#backups"});
  await wait(()=>evaluate("[...document.querySelectorAll('button')].some(b=>b.textContent==='Set up backup password')"));
  assert.equal(await evaluate("[...document.querySelectorAll('button')].find(b=>b.getAttribute('aria-label')==='Back up now').disabled"),true);
  assert.equal(await evaluate("[...document.querySelectorAll('button')].find(b=>b.textContent==='Restore backup').disabled"),true);
  await evaluate("[...document.querySelectorAll('button')].find(b=>b.textContent==='Set up backup password').click()");
  await wait(()=>evaluate("!!document.querySelector('dialog[open] input[name=new_password]')"));
  assert.equal(await evaluate("!!document.querySelector('dialog.backup-password-dialog[open] button[aria-label=\"Close dialog\"] svg')"),true);
  assert.equal(await evaluate("document.querySelectorAll('dialog.backup-password-dialog[open] .password-preview').length"),3);
  await evaluate("document.querySelector('dialog.backup-password-dialog[open] .password-preview').click()");
  await evaluate("window.__backupTheme=localStorage.getItem('theme')");
  for(const width of [1440,900,390]) for(const theme of ["light","dark"]) {
    await command("Emulation.setDeviceMetricsOverride",{width,height:900,deviceScaleFactor:1,mobile:false});
    await evaluate("localStorage.setItem('theme',"+JSON.stringify(theme)+");window.dispatchEvent(new Event('cink-theme-change'))");
    await sleep(300); // Allow theme transitions to settle before capturing.
    assert.ok(await evaluate("(()=>{const d=document.querySelector('dialog.backup-password-dialog[open]'),r=d.getBoundingClientRect();return r.left>=0&&r.right<=innerWidth&&d.scrollWidth<=d.clientWidth+1})()"),"Backup dialog overflow at "+width+" "+theme);
    if(width===390&&theme==="light"||width===1440&&theme==="dark") {
      const shot=await command("Page.captureScreenshot",{format:"png"});
      const name="backup-setup-"+width+"-"+theme+".png",bytes=Buffer.from(shot.data,"base64");
      await writeFile(join(root,name),bytes);
      if(process.env.CINK_BACKUP_CAPTURE_DIR){
        await mkdir(process.env.CINK_BACKUP_CAPTURE_DIR,{recursive:true});
        await writeFile(join(process.env.CINK_BACKUP_CAPTURE_DIR,name),bytes);
      }
    }
  }
  await evaluate("if(window.__backupTheme===null)localStorage.removeItem('theme');else localStorage.setItem('theme',window.__backupTheme);window.dispatchEvent(new Event('cink-theme-change'))");
  await command("Emulation.setDeviceMetricsOverride",{width:390,height:900,deviceScaleFactor:1,mobile:false});
  assert.equal(await evaluate("document.querySelector('dialog.backup-password-dialog[open] input[name=new_password]').type"),"text");
  await evaluate("document.querySelector('dialog.backup-password-dialog[open] .password-preview').click()");
  await evaluate("(()=>{const d=document.querySelector('dialog[open]');const set=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set;for(const [n,v] of Object.entries({new_password:'independent-backup-password',confirm_password:'independent-backup-password',password:'isolated-test-password'})){const i=d.querySelector('[name='+n+']');set.call(i,v);i.dispatchEvent(new Event('input',{bubbles:true}));}d.querySelector('form').requestSubmit()})()");
  await wait(()=>evaluate("document.body.innerText.includes('Backup encryption configured') && !document.querySelector('dialog.settings-recovery-dialog[open]')"));
  assert.equal(await evaluate("[...document.querySelectorAll('button')].some(b=>b.textContent==='Reset backup password')"),false);
  await wait(()=>evaluate("[...document.querySelectorAll('button')].some(b=>b.getAttribute('aria-label')==='Back up now')"));
  await evaluate("[...document.querySelectorAll('button')].find(b=>b.getAttribute('aria-label')==='Back up now').click()");
  await wait(()=>evaluate("!!document.querySelector('dialog.settings-recovery-dialog[open]')"));
  await evaluate("document.querySelector('.settings-recovery-dialog-footer button').click()");
  await wait(()=>evaluate("!document.querySelector('dialog.settings-recovery-dialog[open]')"));
  // Critical verification applies consistently in the individual and All Settings views.
  const setCritical=async enabled=>evaluate("(async()=>{const r=await fetch('/api/settings/critical-verification',{method:'PUT',headers:{'Content-Type':'application/json','X-Cink-Request':'1'},body:"+JSON.stringify(JSON.stringify({enabled,password:"isolated-test-password"}))+"});if(!r.ok)throw Error('Critical setting failed '+r.status)})()");
  await setCritical(false);
  for(const section of ["backups","all"]) {
    await command("Page.navigate",{url:url+"/ui/settings?smoke="+section+"#"+section});
    await wait(()=>evaluate("document.readyState==='complete' && performance.getEntriesByType('navigation')[0]?.name.includes("+JSON.stringify("?smoke="+section)+") && [...document.querySelectorAll('button')].some(b=>b.getAttribute('aria-label')==='Back up now'&&!b.disabled)"));
    await evaluate("[...document.querySelectorAll('button')].find(b=>b.getAttribute('aria-label')==='Back up now').click()");
    try {await wait(()=>evaluate("document.body.innerText.includes('Backup created.')"));}
    catch(e){console.error("Backup UI state:",await evaluate("document.body.innerText.slice(-3500)"));throw e;}
    assert.equal(await evaluate("!!document.querySelector('dialog.settings-recovery-dialog[open]')"),false);
    await evaluate("[...document.querySelectorAll('button')].find(b=>b.textContent==='Change backup password').click()");
    await wait(()=>evaluate("!!document.querySelector('dialog[open] input[name=old_password]')"));
    assert.equal(await evaluate("!!document.querySelector('dialog.settings-recovery-dialog[open] input[name=password]')"),false);
    await evaluate("document.querySelector('.settings-recovery-dialog-footer button').click()");
    assert.equal(await evaluate("[...document.querySelectorAll('button')].some(b=>b.textContent==='Reset backup password')"),false);
  }
  await setCritical(true);
  for(const section of ["backups","all"]) {
    await command("Page.navigate",{url:url+"/ui/settings?recovery="+section+"#"+section});
    await wait(()=>evaluate("location.search==="+JSON.stringify("?recovery="+section)+" && [...document.querySelectorAll('button')].some(b=>b.textContent==='Download recovery archive')"));
    assert.equal(await evaluate("[...document.querySelectorAll('button')].some(b=>b.textContent==='Download database only')"),false);
    assert.equal(await evaluate("(()=>{const h=[...document.querySelectorAll('h3')].map(x=>x.textContent);return h.indexOf('Backup location')>=0 && h.indexOf('Backup location')<h.indexOf('Database recovery') && h.indexOf('Database recovery')<h.indexOf('Automatic schedule')})()"),true);
    await wait(()=>evaluate("[...document.querySelectorAll('button')].some(b=>b.textContent==='Change backup password')"));
    await evaluate("[...document.querySelectorAll('button')].find(b=>b.textContent==='Change backup password').click()");
    await wait(()=>evaluate("!!document.querySelector('dialog[open] input[name=old_password]')"));
    await evaluate("document.querySelector('.settings-recovery-dialog-footer button').click()");
  }
  await command("Page.navigate",{url:url+"/ui/settings?smoke=enabled#all"});
  await wait(()=>evaluate("document.readyState==='complete' && performance.getEntriesByType('navigation')[0]?.name.includes('?smoke=enabled') && [...document.querySelectorAll('button')].some(b=>b.getAttribute('aria-label')==='Back up now'&&!b.disabled)"));
  await evaluate("[...document.querySelectorAll('button')].find(b=>b.getAttribute('aria-label')==='Back up now').click()");
  await wait(()=>evaluate("!!document.querySelector('dialog.settings-recovery-dialog[open] input[type=password]')"));
  await evaluate("document.querySelector('.settings-recovery-dialog-footer button').click()");
  // Exercise a disposable analysis to obtain a real run-detail chart.
  const jobId=smokeId;
  await evaluate("(async()=>{const r=await fetch("+JSON.stringify("/api/jobs/"+jobId+"/run?analyze=true")+",{method:'POST',headers:{'X-Cink-Request':'1'}});if(!r.ok)throw Error('Analysis failed')})()");
  await command("Page.navigate",{url:url+"/ui/dashboard"});
  await wait(()=>evaluate("[...document.querySelectorAll('button.run-status-link')].some(b=>b.textContent==='Analyzed')"));
  await evaluate("[...document.querySelectorAll('button.run-status-link')].find(b=>b.textContent==='Analyzed').click()");
  await wait(()=>evaluate("!!document.querySelector('dialog[open] .run-graph svg')"));
  await evaluate("document.querySelector('dialog[open] .run-graph svg').dispatchEvent(new PointerEvent('pointermove',{bubbles:true,clientX:400,clientY:300}))");
  await wait(()=>evaluate("document.querySelector('dialog[open] .run-speed-tooltip')?.textContent.includes('Transfer speed')"));
  await evaluate("document.querySelector('dialog[open] button[aria-label=Close]').click()");
  await command("Page.navigate",{url:url+"/ui/files"});
  await wait(()=>evaluate("!!document.querySelector('#file-manager input[type=file]') && !!document.querySelector('#file-manager select')?.value && [...document.querySelectorAll('#file-manager button')].some(b=>b.textContent.trim()==='Upload'&&!b.disabled)"));
  // Hold the upload transport open and simulate browser progress events.
  await evaluate("(()=>{const original=XMLHttpRequest.prototype.send;XMLHttpRequest.prototype.send=function(body){if(!this.responseURL){setTimeout(()=>this.upload.dispatchEvent(new ProgressEvent('progress',{lengthComputable:true,loaded:50,total:100})),50);return;}return original.call(this,body)};const input=document.querySelector('#file-manager input[type=file]');const dt=new DataTransfer();dt.items.add(new File(['fixture'],'smoke-upload.txt'));input.files=dt.files;input.dispatchEvent(new Event('change',{bubbles:true}));})()");
  await wait(()=>evaluate("!!document.querySelector('dialog.fm-upload-dialog[open]') && document.querySelector('.fm-upload-dialog [role=status]')?.textContent.includes('50%')"));
  assert.ok(await evaluate("!!document.querySelector('.fm-upload-dialog svg[aria-label*=\"Transfer speed\"]')"));
  await command("Page.navigate",{url:url+"/ui/dashboard"});
  await wait(()=>evaluate("!!document.querySelector('#network-chart') && document.querySelector('.dashboard-cards')?.textContent.includes('Smoke job') && document.querySelector('.dashboard-cards')?.textContent.includes('Analyzed')"));
  for(const width of [1440,900,390]) {
    await command("Emulation.setDeviceMetricsOverride",{width,height:900,deviceScaleFactor:1,mobile:false});
    await sleep(500);
    const shot=await command("Page.captureScreenshot",{format:"png"});
    await writeFile(join(root,"paired-react-dashboard-"+width+".png"),Buffer.from(shot.data,"base64"));
  }
  if(process.env.CINK_AUDIT_CAPTURE_DIR){
    const dest=process.env.CINK_AUDIT_CAPTURE_DIR;
    await mkdir(dest,{recursive:true});
    const stamp=Date.now().toString();
    const routes={
      dashboard:["dashboard","document.querySelector('.dashboard-cards')?.textContent.includes('Smoke job') && document.querySelector('.dashboard-cards')?.textContent.includes('Analyzed')"],
      sync:["sync","document.querySelector('.jobs-table')?.textContent.includes('Smoke job')"],
      directories:["directories","document.body.innerText.includes('Saved directories') && document.body.innerText.includes('destination')"],
      sources:["sources","document.body.innerText.includes('Remote sources') && document.body.innerText.includes('Local source')"],
      files:["files","!!document.querySelector('#file-manager select')?.value && document.querySelector('.fm-table')?.textContent.includes('destination')"],
      settings:["settings/all","!!document.querySelector('#settings-panel .settings-group') && document.body.innerText.includes('Save general settings')"]
    };
    const captureWidths=process.env.CINK_AUDIT_WIDTHS?process.env.CINK_AUDIT_WIDTHS.split(",").map(Number):[1440,900,390];
    for(const width of captureWidths){
      await command("Emulation.setDeviceMetricsOverride",{width,height:900,deviceScaleFactor:1,mobile:false});
      for(const [route,[,ready]] of Object.entries(routes)){
          const address=url+"/ui/"+route+(route==="settings"?"#all":"");
          await command("Page.navigate",{url:address});
          try{
            await wait(()=>evaluate("("+ready+")"));
          }catch(e){console.error("Capture readiness failed:",route,await evaluate("location.href+' '+document.body.innerText.slice(0,1200)"));throw e}
          await sleep(500);
          let shot;
          for(let attempt=0;attempt<3;attempt++){
            try{shot=await command("Page.captureScreenshot",{format:"png"});break}
            catch(e){if(attempt===2)throw e;await sleep(1000)}
          }
          await writeFile(join(dest,stamp+"-react-"+route+"-"+width+".png"),Buffer.from(shot.data,"base64"));
      }
    }
  }
  const post=async(path,body)=>evaluate("(async()=>{const r=await fetch("+JSON.stringify("/api/"+path)+",{method:'POST',headers:{'Content-Type':'application/json','X-Cink-Request':'1'},body:"+JSON.stringify(JSON.stringify(body))+"});if(!r.ok)throw Error('Request failed '+r.status);return r.json()})()");
  // Restricted navigation must be correct on the first render, even with
  // delayed settings responses. Observe every DOM update during navigation.
  await post("users",{username:"smoke-general",password:"initial-password-123",role:"general"});
  await post("users",{username:"smoke-mfa",password:"initial-password-123",role:"general",force_mfa:true});
  // Seed distinct histories only in this disposable browser profile.
  const adminNoticeId=await evaluate(`(async()=>{const s=await (await fetch('/api/auth/session')).json();
    const history=JSON.stringify([{text:'Admin-only smoke notice',type:'success',time:Date.now(),read:false}]);
    localStorage.setItem('cink-notifications-v2:'+s.user_id+':history',history);
    localStorage.setItem('cink-toast-history-v1',history);return s.user_id})()`);
  await post("auth/login",{username:"smoke-general",password:"initial-password-123"});
  await post("auth/password",{username:"smoke-general",current_password:"initial-password-123",password:"changed-password-123"});
  await evaluate(`(async()=>{const s=await (await fetch('/api/auth/session')).json();
    localStorage.setItem('cink-notifications-v2:'+s.user_id+':history',JSON.stringify([{text:'General-only smoke notice',type:'success',time:Date.now(),read:false}]))})()`);
  await command("Page.navigate",{url:url+"/ui/dashboard"});
  await wait(()=>evaluate("!!document.querySelector('#notification-button')"));
  await evaluate("document.querySelector('#notification-button').click()");
  await wait(()=>evaluate("!!document.querySelector('#notification-menu')"));
  assert.ok(await evaluate("document.querySelector('#notification-menu').textContent.includes('General-only smoke notice')"));
  assert.equal(await evaluate("document.querySelector('#notification-menu').textContent.includes('Admin-only smoke notice')"),false);
  await evaluate("[...document.querySelectorAll('#notification-menu button')].find(b=>b.textContent==='Mark all read').click()");
  assert.equal(await evaluate(`JSON.parse(localStorage.getItem('cink-notifications-v2:${adminNoticeId}:history'))[0].read`),false);
  await evaluate("document.querySelector('#notification-menu button[aria-label=\"Close notifications\"]').click()");
  await evaluate("fetch('/api/settings/avatar',{method:'PUT',headers:{'Content-Type':'application/json','X-Cink-Request':'1'},body:JSON.stringify({action:'generate'})}).then(r=>r.json())");
  const monitor=await command("Page.addScriptToEvaluateOnNewDocument",{source:`
    window.__roleLeaks=[];
    const originalFetch=window.fetch;
    window.fetch=async function(input,...args){
      if(String(input).includes('/api/settings'))await new Promise(r=>setTimeout(r,1200));
      return originalFetch.call(this,input,...args);
    };
    new MutationObserver(()=>{
      const tabs=[...document.querySelectorAll('.react-settings-tabs button')].map(b=>b.textContent);
      const links=[...document.querySelectorAll('nav a')].map(a=>a.getAttribute('title'));
      if(tabs.some(t=>!['User Profile','Theme'].includes(t))||links.some(t=>['Directories','Sync sources','User management'].includes(t)))
        window.__roleLeaks.push({tabs,links});
    }).observe(document,{subtree:true,childList:true});
  `});
  await command("Page.navigate",{url:url+"/ui/settings"});
  await wait(()=>evaluate("document.body.innerText.includes('Manage your Cink Stor account and sign-in security.')"));
  await sleep(1500);
  assert.deepEqual(await evaluate("window.__roleLeaks"),[]);
  assert.equal(await evaluate("[...document.querySelectorAll('.react-settings-tabs button')].map(b=>b.textContent).join(',')"),"User Profile,Theme");
  assert.ok(await evaluate("document.querySelector('.profile-role')?.textContent.includes('General user')"));
  await evaluate("[...document.querySelectorAll('.react-settings-tabs button')].find(b=>b.textContent==='Theme').click()");
  await wait(()=>evaluate("location.hash==='#theme' && !!document.querySelector('.theme-controls') && !document.querySelector('.profile-role')"));
  await command("Page.navigate",{url:url+"/ui/settings#theme"});
  await wait(()=>evaluate("!!document.querySelector('.theme-controls')"));
  await evaluate("[...document.querySelectorAll('.react-settings-tabs button')].find(b=>b.textContent==='User Profile').click()");
  await wait(()=>evaluate("!!document.querySelector('.profile-role')"));
  assert.ok(await evaluate("document.querySelector('aside footer')?.textContent.includes('Cink Stor v1.0.7.9')"));
  assert.ok(await evaluate("!!document.querySelector('#profile-button .profile-avatar')"));
  await command("Page.navigate",{url:url+"/ui/sync"});
  await wait(()=>evaluate("!!document.querySelector('main .source-header-action')"));
  await evaluate("document.querySelector('main .source-header-action').click()");
  await wait(()=>evaluate("!!document.querySelector('.sync-guide')"));
  assert.equal(await evaluate("[...document.querySelectorAll('.sync-guide button')].filter(b=>b.textContent.includes('Add directory')).length"),0);
  await evaluate("document.querySelector('dialog[open] button[aria-label=\"Close dialog\"]').click()");
  await command("Page.navigate",{url:url+"/ui/users"});
  await wait(()=>evaluate("location.pathname==='/ui/dashboard' && document.body.innerText.includes('Sync overview')"));
  assert.deepEqual(await evaluate("window.__roleLeaks"),[]);
  await command("Page.removeScriptToEvaluateOnNewDocument",{identifier:monitor.identifier});
  await post("auth/login",{username:"smoke-mfa",password:"initial-password-123"});
  await post("auth/password",{username:"smoke-mfa",current_password:"initial-password-123",password:"changed-password-123"});
  await command("Page.navigate",{url:url+"/ui/dashboard"});
  await wait(()=>evaluate("[...document.querySelectorAll('button')].some(b=>b.textContent==='Set up authenticator')"));
  await evaluate("(()=>{const i=document.querySelector('input[autocomplete=current-password]');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(i,'changed-password-123');i.dispatchEvent(new Event('input',{bubbles:true}))})()");
  await evaluate("[...document.querySelectorAll('button')].find(b=>b.textContent==='Set up authenticator').click()");
  await wait(()=>evaluate("!!document.querySelector('.mfa-qr img')"));
  assert.ok(await evaluate("atob(document.querySelector('.mfa-qr img').src.split(',')[1]).includes('fill=\"white\"')"));
  await evaluate("document.querySelector('.cink-mfa-guide summary').click()");
  assert.ok(await evaluate("[...document.querySelectorAll('button')].some(b=>b.textContent==='Copy setup key')"));
  await post("auth/login",{username:"admin",password:"isolated-test-password"});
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
  await command("Page.navigate",{url:url+"/ui/dashboard"});
  await wait(()=>evaluate("!!document.querySelector('input[name=username]')"));
  }
  console.log(process.env.CINK_ONBOARDING_ONLY?"Onboarding desktop/mobile checks passed.":"React smoke checks passed.");
} finally {
  await closeIsolatedBrowser(ws);
  await cleanupIsolatedRun(root, "cink-react-smoke-", [edge, server], process.env.CINK_SMOKE_EVIDENCE_DIR);
}
