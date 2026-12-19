// Optional Windows Edge smoke test. Uses an isolated database and browser profile.
import {spawn} from 'node:child_process'
import {spawnSync} from 'node:child_process'
import {mkdtemp, mkdir, writeFile, readFile, rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {randomBytes} from 'node:crypto'
import {createServer} from 'node:net'
import assert from 'node:assert/strict'

const root=await mkdtemp(join(tmpdir(),'cink-ui-'))
const sleep=ms=>new Promise(r=>setTimeout(r,ms))
const freePort=()=>new Promise(resolve=>{
 const s=createServer().listen(0,'127.0.0.1',()=>{const p=s.address().port;s.close(()=>resolve(p))})
})
async function wait(fn){
 const end=Date.now()+15000
 while(Date.now()<end){try{const result=await fn();if(result)return result}catch(e){if(e.message.includes('Debugger'))throw e} await sleep(150)}
 throw Error('Timed out waiting for UI')
}
let service,edge,ws
try{
 const port=await freePort(),url='http://127.0.0.1:'+port
 const mount=join(root,'media'),key=join(root,'key'),profile=join(root,'edge')
 await mkdir(mount);await writeFile(key,randomBytes(32).toString('base64url')+'=')
 service=spawn('C:\\Python314\\python.exe',['-m','uvicorn','app.main:app','--host','127.0.0.1','--port',String(port)],{
  env:{...process.env,APP_DATA_DIR:join(root,'data'),CREDENTIAL_KEY:'',CREDENTIAL_KEY_FILE:key,SYNC_MOUNTS:mount,TZ:'UTC'},
  windowsHide:true,stdio:'ignore'
 })
 await wait(async()=> (await fetch(url+'/health')).ok)
 console.log('Isolated service ready')
 edge=spawn('C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',[
  '--headless=new','--disable-gpu','--no-first-run','--window-size=1440,1000','--remote-debugging-port=0','--user-data-dir='+profile,'about:blank'
 ],{windowsHide:true,stdio:'ignore'})
 const devPort=await wait(async()=> (await readFile(join(profile,'DevToolsActivePort'),'utf8')).split('\n')[0])
 const tab=await (await fetch('http://127.0.0.1:'+devPort+'/json/new?'+url,{method:'PUT'})).json()
 console.log('Edge tab ready')
 ws=new WebSocket(tab.webSocketDebuggerUrl)
 await Promise.race([new Promise((r,j)=>{ws.onopen=r;ws.onerror=j}),sleep(5000).then(()=>{throw Error('Debugger connection timed out')})])
 console.log('Debugger connected')
 let id=0
 const pending=new Map()
 ws.onmessage=e=>{const msg=JSON.parse(e.data);if(pending.has(msg.id)){pending.get(msg.id)(msg);pending.delete(msg.id)}}
 async function evaluate(expression){
  const n=++id
  if(n<4)console.log('Evaluate',n)
  const result=new Promise(r=>pending.set(n,r))
  ws.send(JSON.stringify({id:n,method:'Runtime.evaluate',params:{expression,returnByValue:true,awaitPromise:true}}))
  const reply=await Promise.race([result,sleep(5000).then(()=>{throw Error('Debugger evaluation timed out')})])
  if(n<4)console.log('Evaluated',n)
  if(reply.result?.exceptionDetails)throw Error(reply.result.exceptionDetails.text)
  return reply.result?.result?.value
 }
 await wait(()=>evaluate("!!document.querySelector('#auth-form')"))
 await wait(()=>evaluate("!!document.querySelector('#auth-form .password-preview')"))
 assert.ok(await evaluate("(()=>{const a=document.querySelector('#auth-form .password-preview').getBoundingClientRect(),b=document.querySelector('#auth-form input[name=password]').getBoundingClientRect();return a.left>b.left+b.width*.75})()"))
 console.log('Login form ready')
 await evaluate("(()=>{let f=document.querySelector('#auth-form');f.username.value='admin';f.password.value='admin';f.requestSubmit()})()")
 await wait(()=>evaluate("document.querySelector('#auth-panel h1')?.textContent==='Change your password'"))
 console.log('Password change required')
 await evaluate("(()=>{let f=document.querySelector('#auth-form');f.current_password.value='admin';f.password.value='isolated-test-password';f.confirm.value='isolated-test-password';f.requestSubmit()})()")
 await wait(()=>evaluate("!document.body.classList.contains('auth-locked') && !!document.querySelector('.activity-chart')"))
 console.log('Dashboard ready')
 await wait(()=>evaluate("!!document.querySelector('.whats-new-dialog[open]')"))
 await evaluate("document.querySelector('[data-view-release]').click()")
 await wait(()=>evaluate("!!document.querySelector('.changelog-release')"))
 await wait(()=>evaluate("!changelogAcknowledging && !changelogData?.unread"))
 await evaluate("document.querySelector('[data-do=\"page 0\"]').click()")
 assert.equal(await evaluate("getComputedStyle(document.querySelector('main>header')).position"),'sticky')
 assert.ok(await evaluate("!!document.querySelector('.dashboard-cards>.grid>article')"))
 await evaluate("document.querySelector('[data-do=\"page 4\"]').click()")
 await evaluate("document.querySelector('[data-setting=\"0\"]').click()")
 await wait(()=>evaluate("!!document.querySelector('#general-form select')"))
 await evaluate("document.querySelector('[data-setting=\"1\"]').click()")
 await wait(()=>evaluate("!!document.querySelector('[data-mfa-setup]')"))
 await evaluate("document.querySelector('[data-mfa-setup]').click()")
 await wait(()=>evaluate("!!document.querySelector('dialog[open] input[name=password]')"))
 await evaluate("(()=>{let f=document.querySelector('dialog[open] form');f.password.value='isolated-test-password';f.requestSubmit()})()")
 await wait(()=>evaluate("!!document.querySelector('dialog[open] .mfa-qr')"))
 await evaluate("document.querySelector('dialog[open] header button').click()")
 await evaluate("document.querySelector('[data-setting=\"2\"]').click()")
 await wait(()=>evaluate("!!document.querySelector('#notice-types-form')"))
 assert.ok(await evaluate("!!document.querySelector('.notice-form[data-provider=telegram] input[name=target]')"))
 await evaluate("(()=>{let f=document.querySelector('.notice-form[data-provider=telegram]');f.target.value='123';f.token.value='test-token';f.enabled.checked=true;f.requestSubmit()})()")
 await wait(()=>evaluate("!document.querySelector('[data-test-notice=telegram]')?.disabled"))
 await evaluate("(()=>{let f=document.querySelector('#notice-types-form');f.querySelector('[value=analyzed]').checked=true;f.requestSubmit()})()")
 await wait(()=>evaluate("!!document.querySelector('#notice-types-form [value=analyzed]:checked')"))
 await evaluate("document.querySelector('[data-setting=\"4\"]').click()")
 await wait(()=>evaluate("document.querySelectorAll('.palette-card').length>=10"))
 await evaluate("message('Settings saved')")
 assert.ok(await evaluate("!!document.querySelector('.toast-item .toast-symbol svg')"))
 assert.equal(await evaluate("document.querySelector('.toast-item').textContent.includes('<svg')"),false)
 await evaluate("document.querySelector('.toast-item button').click()")
 await evaluate("document.querySelector('[data-setting=\"5\"]').click()")
 await wait(()=>evaluate("!!document.querySelector('.resource-grid')"))
 await evaluate("document.querySelector('[data-recovery-export]').click()")
 await wait(()=>evaluate("!!document.querySelector('dialog[open] input[name=password]')"))
 await evaluate("document.querySelector('dialog[open] header button').click()")
 await evaluate("document.querySelector('[data-recovery-restore]').click()")
 await wait(()=>evaluate("!!document.querySelector('dialog[open] input[name=backup]')"))
 await evaluate("document.querySelector('dialog[open] header button').click()")
 await evaluate("document.querySelector('[data-setting=\"3\"]').click()")
 await wait(()=>evaluate("!!document.querySelector('#log-search')"))
 await evaluate("document.querySelector('#menu').click()")
 await wait(()=>evaluate("document.body.classList.contains('nav-collapsed')"))
 await sleep(350)
 assert.ok(await evaluate("(()=>{let b=document.querySelector('nav button'),s=b.querySelector('svg').getBoundingClientRect(),r=b.getBoundingClientRect();return Math.abs(s.left+s.width/2-r.left-r.width/2)<2})()"))
 await evaluate("document.querySelector('#menu').click()")
 await evaluate("document.querySelector('[data-do=\"page 1\"]').click()")
 await wait(()=>evaluate("!!document.querySelector('#action [data-do=job]')"))
 await evaluate("document.querySelector('#action [data-do=job]').click()")
 await wait(()=>evaluate("!!document.querySelector('dialog[open] select[name=dir0]')"))
 assert.ok(await evaluate("document.querySelector('dialog[open] select[name=dir0]').options.length>1"))
 assert.ok(await evaluate("document.querySelector('dialog[open] select[name=dir1]').options.length>1"))
 assert.ok(await evaluate("!!document.querySelector('dialog[open] .switch input[name=delete_extras]')"))
 assert.equal(await evaluate("getComputedStyle(document.querySelector('dialog[open] footer')).visibility"),'visible')
 assert.equal(await evaluate("getComputedStyle(document.querySelector('dialog[open] footer')).position"),'sticky')
 await evaluate("document.querySelector('dialog[open] form').requestSubmit()")
 await wait(()=>evaluate("!!document.querySelector('dialog[open] .field-error')"))
 assert.equal(await evaluate("document.querySelector('dialog[open] input[name=name]').getAttribute('aria-invalid')"),'true')
 assert.equal(await evaluate("!!document.querySelector('dialog[open] select[name=mode] option[value=manual]')"),false)
 await evaluate("document.querySelector('dialog[open] header button').click()")
 assert.equal(await evaluate("document.body.classList.contains('auth-locked')"),false)
 await evaluate("document.querySelector('[data-do=\"page 5\"]').click()")
 await wait(()=>evaluate("!!document.querySelector('#file-manager [data-fm-source] option')"))
 await evaluate("document.querySelector('[data-fm-new]').click()")
 await wait(()=>evaluate("!!document.querySelector('dialog[open] input[name=name]')"))
 await evaluate("(()=>{let f=document.querySelector('dialog[open] form');f.elements.namedItem('name').value='Documents';f.requestSubmit()})()")
 await wait(()=>evaluate("!!document.querySelector('[data-fm-open=Documents]')"))
 await evaluate("document.querySelector('[data-fm-open=Documents]').click()")
 await wait(()=>evaluate("document.querySelector('.fm-status')?.textContent==='0 items'"))
 await evaluate("(async()=>{let s=document.querySelector('[data-fm-source]').value.split(':');await fetch('/api/file-manager/upload?'+new URLSearchParams({kind:s[0],id:s[1],path:'Documents',name:'test.txt'}),{method:'POST',headers:{'X-Cink-Request':'1'},body:'hello'});document.querySelector('[data-fm-up]').click()})()")
 await wait(()=>evaluate("!!document.querySelector('[data-fm-open=Documents]')"))
 await evaluate("document.querySelector('[data-fm-open=Documents]').click()")
 await wait(()=>evaluate("!!document.querySelector('[data-fm-open=\"test.txt\"]')"))
 await evaluate("document.querySelector('[data-fm-open=\"test.txt\"]').click()")
 await wait(()=>evaluate("document.querySelector('dialog[open] textarea[name=content]')?.value==='hello'"))
 await evaluate("(()=>{let f=document.querySelector('dialog[open] form');f.content.value='edited';f.requestSubmit()})()")
 await wait(()=>evaluate("!document.querySelector('dialog[open]')"))
 await evaluate("document.querySelector('[data-fm-select-all]').click()")
 assert.ok(await evaluate("!!document.querySelector('.fm-selection [data-fm-bulk=copy]')"))
 await evaluate("document.querySelector('[data-fm-deselect]').click()")
 await evaluate("(()=>{let m=document.querySelector('.fm-menu');m.open=true;m.querySelector('[data-fm-action=copy]').click()})()")
 await evaluate("document.querySelector('[data-fm-up]').click()")
 await wait(()=>evaluate("!!document.querySelector('[data-fm-paste]')"))
 assert.equal(await evaluate("!!document.querySelector('.fm-clipboard:not(:empty)')"),false)
 await evaluate("document.querySelector('[data-fm-paste]').click()")
 await wait(()=>evaluate("!!document.querySelector('.fm-activity-card')"))
 assert.equal(await evaluate("!!document.querySelector('dialog[open]')"),false)
 await wait(()=>evaluate("!!document.querySelector('[data-fm-open=\"test.txt\"]')"))
 console.log('Isolated login, forced change, dashboard and settings UI passed.')
}finally{
 console.log('Closing isolated test processes')
 ws?.close()
 if(edge?.pid)spawnSync('taskkill',['/PID',String(edge.pid),'/T','/F'],{windowsHide:true,stdio:'ignore',timeout:3000})
 service?.kill()
 await sleep(800)
 // Browser profiles can remain locked briefly on Windows.
 await Promise.race([rm(root,{recursive:true,force:true,maxRetries:1,retryDelay:100}).catch(()=>{}),sleep(2000)])
}
