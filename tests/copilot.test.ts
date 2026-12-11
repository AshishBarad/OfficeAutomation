import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildEpicBriefingUserMessage, buildUserMessage } from '../lib/ai-prompts';
import { epicDeepDiveSchema, parseCopilotJson, parseEpicBriefing, steeringSchema } from '../lib/copilot-format';
import { cleanDescription } from '../lib/ai-payload';
import { getActiveAiProvider } from '../lib/ai-router';
import { copilotModelOptions, isValidCopilotModel } from '../lib/copilot-models';
import type { SprintBundle } from '../lib/ai-types';
import type { AppConfig } from '../lib/config';

test('AI prompts include cleaned description excerpts but no other Jira fields, for every issue type', () => {
  const fields = {
    summary: 'Synthetic work',
    status: { name: 'Done' },
    issuetype: { name: 'Story' },
    description: 'h2. Goal\nMigrate the *billing* service to the [new platform|https://private.example.test/x]. Contact owner@example.test {code}secret()\n{code}',
    assignee: { emailAddress: 'private@example.test' },
    reporter: { displayName: 'Private Person' },
  };
  const issue = { key: 'TEST-1', fields };
  const bundles: SprintBundle[] = [{
    sprintId: '1',
    sprint: { id: 1, name: 'Sprint 1', startDate: '', endDate: '', goal: 'Synthetic goal' },
    epics: [{
      key: 'TEST-2', summary: 'Epic', status: 'Done', description: 'Epic purpose: replace the legacy gateway.',
      stories: [{ issue, subIssues: [issue] }],
      orphanIssues: [issue],
    }],
    noEpic: [issue],
  }];
  for (const prompt of [
    buildUserMessage(bundles),
    buildEpicBriefingUserMessage('TEST-2', 'Epic', bundles),
  ]) {
    assert.match(prompt, /Synthetic work/);
    assert.match(prompt, /Migrate the billing service to the new platform/);
    assert.match(prompt, /replace the legacy gateway/);
    assert.match(prompt, /WHAT WORK WAS DONE/);
    assert.doesNotMatch(prompt, /private@example\.test|owner@example\.test|private\.example\.test|Private Person|secret\(\)/);
  }
});

test('description excerpts are cleaned, handle Atlassian document format and are shortened', () => {
  assert.equal(cleanDescription(null, 100), '');
  assert.equal(
    cleanDescription({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Rework the cache layer' }] }] }, 100),
    'Rework the cache layer'
  );
  const long = cleanDescription('word '.repeat(200), 50);
  assert.ok(long.length <= 51 && long.endsWith('…'));
});

test('Copilot JSON validates the expected output shape', () => {
  const epic = { epicKey: 'TEST-2', epicName: 'Epic', intro: '', sprintProgress: [], challenges: [] };
  assert.deepEqual(parseCopilotJson(JSON.stringify(epic), epicDeepDiveSchema), epic);
  assert.throws(() => parseEpicBriefing(JSON.stringify(epic), 'TEST-3'), /wrong epic/);
  assert.throws(() => parseCopilotJson('not json', epicDeepDiveSchema), /invalid JSON/);
  assert.throws(() => parseCopilotJson('{"sprintProgress":[]}', epicDeepDiveSchema), /incomplete or invalid/);
  assert.throws(() => parseCopilotJson(JSON.stringify({
    sprintRange: '', summaryIntro: '', executiveSummary: [{ feature: '', description: '', status: 'unknown' }],
    epicDeepDives: [], otherWorkstreams: [], collaborationBullets: [],
  }), steeringSchema), /incomplete or invalid/);
});

test('Copilot is opt-in and automatic provider precedence is preserved', () => {
  const config: AppConfig = {
    jira: { baseUrl: '', email: '', apiToken: '', username: '', password: '', defaultProject: '', isCloud: false, serverAuthMode: 'pat' },
    confluence: { baseUrl: '', email: '', apiToken: '', username: '', password: '', spaceKey: '', parentPageId: '' },
    teams: { defaultWebhookUrl: '', notifyChannel: 'none' },
    alerts: { rules: [], pollIntervalMinutes: 15 },
    azureAi: { endpoint: 'synthetic', apiKey: 'synthetic', deploymentName: 'synthetic', apiVersion: '' },
    openAi: { apiKey: 'synthetic', model: '' },
    steering: { parentPageId: '', aiProvider: 'auto', copilotModel: 'fusion' },
  };
  assert.equal(getActiveAiProvider(config), 'openai');
  config.openAi.apiKey = '';
  assert.equal(getActiveAiProvider(config), 'azure');
  config.steering.aiProvider = 'copilot';
  assert.equal(getActiveAiProvider(config), 'copilot');
  config.azureAi.endpoint = '';
  assert.equal(getActiveAiProvider(config), 'copilot');
  config.steering.aiProvider = 'auto';
  assert.equal(getActiveAiProvider(config), null);
});

test('Copilot catalog includes Fusion and account-specific model availability', () => {
  const models = [
    { id: 'auto', name: 'Auto', capabilities: {} },
    { id: 'model-a', name: 'Model A', capabilities: {} },
    { id: 'model-b', name: 'Model B', capabilities: {}, policy: { state: 'disabled' as const },
      warningText: { dataRetention: 'Retention warning' } },
  ];
  const tier = {
    id: 'balance', displayName: 'Fusion', description: '', type: 'fusion',
    fusionTier: 'standard', status: { enabled: true },
  };
  assert.deepEqual(copilotModelOptions({ list: models, auto: { defaultTier: 'balance', tiers: [tier] } }), [
    { id: 'fusion', name: 'Copilot Fusion', available: true },
    { id: 'auto', name: 'Auto', available: true },
    { id: 'model-a', name: 'Model A', available: true },
    { id: 'model-b', name: 'Model B', available: false, notices: ['Retention warning'] },
  ]);
  assert.equal(copilotModelOptions({ list: models, auto: { defaultTier: '', tiers: [] } })[0].available, false);
  assert.equal(copilotModelOptions({ list: models, auto: { defaultTier: '', tiers: [{ ...tier, status: { enabled: false } }] } })[0].available, false);
  assert.equal(copilotModelOptions({ list: models })[0].available, true);
  assert.throws(() => copilotModelOptions({ list: [{ id: 'missing-name' }] }));
});

test('Copilot model IDs reject empty, padded, and excessively long values', () => {
  assert.equal(isValidCopilotModel('model-a'), true);
  assert.equal(isValidCopilotModel(''), false);
  assert.equal(isValidCopilotModel(' model-a '), false);
  assert.equal(isValidCopilotModel('a'.repeat(201)), false);
  assert.equal(isValidCopilotModel(null), false);
});
