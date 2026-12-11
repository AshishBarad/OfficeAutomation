import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { mock, test } from 'node:test';

test('Copilot applies the selected account and model to every AI request', async () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'copilot-routing-test-'));
  const previousHome = process.env.HOME;
  process.env.HOME = home;
  const calls: string[] = [];
  let sessionOptions: Record<string, unknown> | undefined;
  let response = '';
  const session = {
    sessionId: 'session',
    rpc: { accounts: { setActive: async ({ accountId }: { accountId: string }) => { calls.push(`account:${accountId}`); } } },
    setModel: async (model: string, options?: { fusionTier?: string }) => {
      calls.push(`model:${model}:${options?.fusionTier ?? ''}`);
    },
    sendAndWait: async () => {
      calls.push('send');
      return { data: { content: response } };
    },
  };
  const client = {
    start: async () => {},
    createSession: async (options: Record<string, unknown>) => {
      sessionOptions = options;
      return session;
    },
  };
  const moduleMock = mock.module(require.resolve('../lib/copilot-client'), {
    namedExports: {
      readCopilotSelection: () => ({ signedOut: false, accountId: 'account-a' }),
      createCopilotClient: () => client,
      closeCopilotClient: async () => {},
    },
  });
  try {
    const { analyzeEpicForSteeringCopilot, analyzeSprintDataForSteeringCopilot, testCopilotConnection } = await import('../lib/copilot-ai');
    response = JSON.stringify({ sprintRange: '', summaryIntro: '', executiveSummary: [], epicDeepDives: [], otherWorkstreams: [], collaborationBullets: [] });
    await analyzeSprintDataForSteeringCopilot([], undefined, 'fusion');
    response = JSON.stringify({ epicKey: 'TEST-1', epicName: 'Epic', intro: '', sprintProgress: [], challenges: [] });
    await analyzeEpicForSteeringCopilot('TEST-1', 'Epic', [], 'model-a');
    await testCopilotConnection('model-b');
    assert.deepEqual(calls, [
      'account:account-a', 'model:fusion:standard', 'send',
      'account:account-a', 'model:model-a:', 'send',
      'account:account-a', 'model:model-b:', 'send',
    ]);
    assert.deepEqual(sessionOptions?.tools, { availableTools: [] });
    assert.deepEqual(sessionOptions?.skills, { enabled: false });
    assert.deepEqual(sessionOptions?.instructions, { skipCustomInstructions: true });
    assert.equal(sessionOptions?.workingDirectory, path.join(home, '.jira-automation', 'copilot', 'workspace'));
  } finally {
    moduleMock.restore();
    if (previousHome === undefined) delete process.env.HOME;
    else process.env.HOME = previousHome;
    fs.rmSync(home, { recursive: true, force: true });
  }
});
