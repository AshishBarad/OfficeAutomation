import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { NextRequest } from 'next/server';
import { isSameOriginRequest } from '../lib/request-origin';

test('allows browser same-origin requests but rejects other origins', () => {
  const request = (origin: string) => new NextRequest('http://localhost:46147/api', {
    headers: { host: '127.0.0.1:46147', origin },
  });
  assert.equal(isSameOriginRequest(request('http://127.0.0.1:46147')), true);
  assert.equal(isSameOriginRequest(request('http://example.test')), false);
  assert.equal(isSameOriginRequest(request('https://127.0.0.1:46147')), false);
  assert.equal(isSameOriginRequest(request('null')), false);
});

test('Copilot account selection persists and invalid state fails closed', async () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'copilot-auth-test-'));
  const previousHome = process.env.HOME;
  process.env.HOME = home;
  try {
    const { readCopilotSelection, writeCopilotSelection } = await import('../lib/copilot-client');
    assert.deepEqual(readCopilotSelection(), { signedOut: false });
    writeCopilotSelection({ signedOut: false, accountId: 'synthetic-account' });
    assert.deepEqual(readCopilotSelection(), { signedOut: false, accountId: 'synthetic-account' });
    writeCopilotSelection({ signedOut: true });
    assert.deepEqual(readCopilotSelection(), { signedOut: true });
    fs.writeFileSync(path.join(home, '.jira-automation', 'copilot-account.json'), '{"signedOut":"false"}');
    assert.throws(() => readCopilotSelection());
  } finally {
    if (previousHome === undefined) delete process.env.HOME;
    else process.env.HOME = previousHome;
    fs.rmSync(home, { recursive: true, force: true });
  }
});
