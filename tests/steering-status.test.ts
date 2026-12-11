import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildSteeringPageHTML } from '../lib/steering';
import { steeringSchema } from '../lib/copilot-format';
import type { SteeringContent } from '../lib/ai-types';

const content: SteeringContent = {
  sprintRange: 'Sprint 1',
  summaryIntro: 'Intro',
  executiveSummary: [{ feature: 'Shipped feature', description: 'Done', status: 'live' }],
  epicDeepDives: [],
  otherWorkstreams: [],
  collaborationBullets: [],
};

test('Live status renders as a green Confluence status, without a legend, and is accepted by validation', () => {
  const html = buildSteeringPageHTML(content);
  assert.match(html, /<ac:parameter ac:name="colour">Green<\/ac:parameter><ac:parameter ac:name="title">LIVE<\/ac:parameter>/);
  assert.doesNotMatch(html, /Legend/);
  assert.doesNotThrow(() => steeringSchema.parse(content));
});

test('epic deep dives sit under one Deep Dive into Epics section numbered 2.1, 2.2 and later sections shift', () => {
  const dive = (epicKey: string, epicName: string) => ({
    epicKey, epicName, intro: 'Intro', sprintProgress: [{ sprintName: 'Sprint 1', activities: 'Work' }], challenges: [],
  });
  const withDives: SteeringContent = {
    ...content,
    epicDeepDives: [dive('A-1', 'Alpha'), dive('A-2', 'Bravo')],
    otherWorkstreams: [{ title: 'Misc', bullets: ['x'] }],
    collaborationBullets: ['sync'],
  };
  const html = buildSteeringPageHTML(withDives);
  assert.equal(html.match(/<h2>2\. Deep Dive into Epics<\/h2>/g)?.length, 1);
  assert.match(html, /<h3>2\.1 Alpha<\/h3>/);
  assert.match(html, /<h3>2\.2 Bravo<\/h3>/);
  assert.doesNotMatch(html, /— Deep Dive/);
  assert.match(html, /<h2>3\. Other Major Workstreams<\/h2>/);
  assert.match(html, /<h2>4\. Collaboration with Stakeholders<\/h2>/);

  const noDives = buildSteeringPageHTML({ ...withDives, epicDeepDives: [] });
  assert.doesNotMatch(noDives, /Deep Dive into Epics/);
  assert.match(noDives, /<h2>2\. Other Major Workstreams<\/h2>/);
});
