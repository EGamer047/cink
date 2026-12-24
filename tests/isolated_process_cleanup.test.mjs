import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, readFile, access, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { cleanupIsolatedRun } from './isolated_process_cleanup.mjs';

test('isolated cleanup preserves requested screenshots and removes the run', async () => {
  const root = await mkdtemp(join(tmpdir(), 'cink-cleanup-test-'));
  const evidence = await mkdtemp(join(tmpdir(), 'cink-evidence-test-'));
  try {
    await writeFile(join(root, 'screen.png'), 'screenshot');
    await cleanupIsolatedRun(root, 'cink-cleanup-test-', [], evidence);
    await assert.rejects(access(root));
    assert.equal(await readFile(join(evidence, 'screen.png'), 'utf8'), 'screenshot');
  } finally {
    await rm(root, { recursive: true, force: true });
    await rm(evidence, { recursive: true, force: true });
  }
});

test('isolated cleanup refuses unexpected directories', async () => {
  await assert.rejects(cleanupIsolatedRun(tmpdir(), 'cink-cleanup-test-', []));
});
