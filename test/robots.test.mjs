import test from 'node:test';
import assert from 'node:assert/strict';

import { parseRobotsPolicy } from '../src/robots.mjs';

test('RFC 9309: blocks training bots while allowing live retrieval bots cleanly', () => {
  const robots = `
User-agent: *
Allow: /

User-agent: GPTBot
Disallow: /

User-agent: ClaudeBot
Disallow: /

User-agent: Google-Extended
Disallow: /

User-agent: OAI-SearchBot
Allow: /

User-agent: PerplexityBot
Allow: /

User-agent: Claude-SearchBot
Allow: /

Sitemap: https://example.com/sitemap.xml
`;

  const parsed = parseRobotsPolicy(robots, '/pricing/');
  assert.equal(parsed.retrievalAllowed, true);
  assert.equal(parsed.trainingAllowed, false);
  assert.deepEqual(parsed.blockedRetrievalBots, []);
  assert.deepEqual(parsed.blockedTrainingBots, ['GPTBot', 'ClaudeBot', 'Google-Extended']);
  assert.deepEqual(parsed.sitemaps, ['https://example.com/sitemap.xml']);

  const scored = Object.fromEntries(parsed.bots.map((b) => [b.bot, b.allowed]));
  assert.equal(scored['OAI-SearchBot'], true);
  assert.equal(scored['PerplexityBot'], true);
  assert.equal(scored['GPTBot'], false);
  assert.equal(scored['ClaudeBot'], false);
  assert.equal(scored['Google-Extended'], false);
});

test('RFC 9309: longest-match Allow overrides shorter Disallow, and empty Disallow allows all', () => {
  const robots = `
User-agent: OAI-SearchBot
Disallow: /
Allow: /public/

User-agent: PerplexityBot
Disallow:
`;
  const onPublic = parseRobotsPolicy(robots, '/public/page');
  const oaiPublic = onPublic.bots.find((b) => b.bot === 'OAI-SearchBot');
  const pplxPublic = onPublic.bots.find((b) => b.bot === 'PerplexityBot');
  assert.equal(oaiPublic.allowed, true);
  assert.equal(pplxPublic.allowed, true);

  const onPrivate = parseRobotsPolicy(robots, '/private/page');
  const oaiPrivate = onPrivate.bots.find((b) => b.bot === 'OAI-SearchBot');
  assert.equal(oaiPrivate.allowed, false);
  assert.equal(onPrivate.retrievalAllowed, false);
  assert.deepEqual(onPrivate.blockedRetrievalBots, ['OAI-SearchBot']);
});
