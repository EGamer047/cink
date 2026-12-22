// Capture the React workspace using the isolated synthetic Cink demo.
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { spawn, execFile } from 'node:child_process'
import { promisify } from 'node:util'

const run = promisify(execFile)
const root = path.resolve('.')
const output = path.join(root, 'docs', 'screenshots')
const edge = process.env.EDGE_PATH || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'
const python = process.env.PYTHON_PATH || 'python'
const temp = await fs.mkdtemp(path.join(os.tmpdir(), 'cink-readme-'))
const port = 18767
const wrapper = `
from scripts.cink_demo import app
from fastapi import Request
from fastapi.responses import JSONResponse

@app.middleware("http")
async def fictional(request: Request, call_next):
    if request.url.path == "/ui-config.json":
        return JSONResponse({"pages": ["dashboard", "sync", "directories", "sources", "files", "settings", "users"]})
    if request.url.path == "/api/auth/session":
        return JSONResponse(dict(authenticated=True, role="admin", username="demo-admin", mfa_enabled=True, mfa_required=False))
    if request.url.path == "/api/users":
        return JSONResponse({"users": [
            dict(id=1, username="demo-admin", role="admin", enabled=True, mfa_enabled=True, force_mfa=False, must_change=False, last_login=1797900000, failed_attempts=0),
            dict(id=2, username="demo-network", role="network", enabled=True, mfa_enabled=True, force_mfa=False, must_change=False, last_login=1797800000, failed_attempts=0),
            dict(id=3, username="demo-operator", role="general", enabled=True, mfa_enabled=False, force_mfa=True, must_change=False, last_login=None, failed_attempts=0)
        ]})
    return await call_next(request)
`
let server
try {
  await fs.mkdir(output, { recursive: true })
  await fs.writeFile(path.join(temp, 'demo_wrapper.py'), wrapper)
  // The demo imports no production database or storage configuration.
  server = spawn(python, ['-m', 'uvicorn', 'demo_wrapper:app', '--app-dir', temp, '--host', '127.0.0.1', '--port', String(port)], {
    cwd: root, windowsHide: true, stdio: 'inherit'
  })
  let spawnError
  server.on('error', error => { spawnError = error })
  let ready = false
  for (let i = 0; i < 100; i++) {
    if (spawnError) throw spawnError
    if (server.exitCode !== null) throw Error('Demo server exited before startup')
    try {
      const response = await fetch(`http://127.0.0.1:${port}/ui-config.json`)
      const config = await response.json()
      if (config.pages?.includes('users')) { ready = true; break }
    } catch { /* Wait for the isolated server. */ }
    await new Promise(resolve => setTimeout(resolve, 100))
  }
  if (!ready) throw Error('Isolated demo server did not start')
  for (const page of ['dashboard', 'sync', 'directories', 'sources', 'files', 'settings', 'users']) {
    const capture = path.join(temp, page + '.png')
    await run(edge, [
      '--headless', '--disable-gpu', '--no-first-run', '--no-default-browser-check',
      '--user-data-dir=' + path.join(temp, 'edge-profile-' + page), '--window-size=1440,1000',
      '--hide-scrollbars', '--virtual-time-budget=6000',
      '--screenshot=' + capture,
      `http://127.0.0.1:${port}/ui/${page}`
    ], { windowsHide: true, timeout: 45000 })
    let captured = false
    for (let i = 0; i < 100; i++) {
      try {
        if ((await fs.stat(capture)).size > 0) { captured = true; break }
      } catch { /* Edge may still be writing the screenshot. */ }
      await new Promise(resolve => setTimeout(resolve, 100))
    }
    if (!captured) throw Error('Screenshot missing for ' + page)
    await fs.copyFile(capture, path.join(output, 'react-' + page + '.png'))
    console.log('Captured ' + page)
  }
} finally {
  if (server && server.exitCode === null) {
    const closed = new Promise(resolve => server.once('close', resolve))
    server.kill()
    await closed
  }
  await fs.rm(temp, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
}
