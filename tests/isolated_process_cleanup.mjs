import { spawnSync } from 'node:child_process';
import { readdir, mkdir, copyFile, rm } from 'node:fs/promises';
import { basename, dirname, join, resolve } from 'node:path';
import { tmpdir } from 'node:os';

export async function closeIsolatedBrowser(socket) {
  if (socket?.readyState === 1) {
    try { socket.send(JSON.stringify({ id: 2147483647, method: 'Browser.close' })); }
    catch { /* The browser may already have exited. */ }
    await new Promise(resolve => setTimeout(resolve, 500));
  }
  socket?.close();
}

// Only remove a directory created by the calling isolated test.
export async function cleanupIsolatedRun(root, prefix, children, evidenceDirectory) {
  const absolute = resolve(root);
  if (dirname(absolute) !== resolve(tmpdir()) || !basename(absolute).startsWith(prefix)) {
    throw new Error('Refusing to remove an unexpected test directory');
  }
  for (const child of children) {
    if (!child?.pid || child.exitCode !== null || child.signalCode !== null) continue;
    if (process.platform === 'win32') {
      spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore', timeout: 5000 });
    } else {
      child.kill();
    }
  }
  // Edge can relaunch itself under a new PID on Windows. Match the unique
  // profile created for this run so the relaunched browser also exits.
  const profileId = basename(absolute);
  if (process.platform === 'win32' && /^cink-(react-smoke|parity)-[A-Za-z0-9]+$/.test(profileId)) {
    const script = `$id=$env:CINK_ISOLATED_PROFILE_ID; ` +
      `Get-CimInstance Win32_Process -Filter "Name='msedge.exe'" | ` +
      `Where-Object { $_.CommandLine -and $_.CommandLine.Contains('--user-data-dir=') -and ` +
      `$_.CommandLine.Contains($id) -and $_.CommandLine.Contains('--headless') -and ` +
      `$_.CommandLine -notmatch '--type=' } | ForEach-Object { ` +
      `& taskkill.exe /PID $_.ProcessId /T /F | Out-Null }`;
    const result = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], {
      env: { ...process.env, CINK_ISOLATED_PROFILE_ID: profileId }, windowsHide: true, stdio: 'ignore', timeout: 10000,
    });
    if (result.error || result.status !== 0) {
      console.warn('Could not inspect relaunched Edge processes; attempting temporary-directory cleanup.');
    }
  }
  if (evidenceDirectory) {
    await mkdir(evidenceDirectory, { recursive: true });
    for (const entry of await readdir(absolute, { withFileTypes: true })) {
      if (entry.isFile() && entry.name.endsWith('.png')) {
        await copyFile(join(absolute, entry.name), join(evidenceDirectory, entry.name));
      }
    }
  }
  await rm(absolute, { recursive: true, force: true, maxRetries: 8, retryDelay: 250 });
}
