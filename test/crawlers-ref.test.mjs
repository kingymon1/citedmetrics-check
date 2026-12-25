import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_PATH = path.resolve(__dirname, '../data/ai-crawlers-reference.json');
const SCHEMA_PATH = path.resolve(__dirname, '../data/ai-crawlers-reference.schema.json');

const REQUIRED_16_TOKENS = [
  'OAI-SearchBot',
  'ChatGPT-User',
  'GPTBot',
  'PerplexityBot',
  'Perplexity-User',
  'Claude-SearchBot',
  'Claude-User',
  'ClaudeBot',
  'Googlebot',
  'Google-Extended',
  'Applebot',
  'Applebot-Extended',
  'Bingbot',
  'CCBot',
  'Meta-ExternalAgent',
  'Amazonbot',
];

const dataRaw = fs.readFileSync(DATA_PATH, 'utf8');
const schemaRaw = fs.readFileSync(SCHEMA_PATH, 'utf8');
const data = JSON.parse(dataRaw);
const schema = JSON.parse(schemaRaw);

function validateSchema(instance, sch, loc = '$') {
  const errors = [];
  const allowedTypes = Array.isArray(sch.type) ? sch.type : sch.type ? [sch.type] : [];
  if (allowedTypes.length > 0) {
    const actual = instance === null ? 'null' : Array.isArray(instance) ? 'array' : typeof instance;
    if (!allowedTypes.includes(actual)) {
      errors.push(`${loc}: expected type ${allowedTypes.join('|')}, got ${actual}`);
      return errors;
    }
  }
  if (instance === null) return errors;

  if (sch.const !== undefined && instance !== sch.const) {
    errors.push(`${loc}: expected const ${JSON.stringify(sch.const)}, got ${JSON.stringify(instance)}`);
  }
  if (sch.enum && !sch.enum.includes(instance)) {
    errors.push(`${loc}: value ${JSON.stringify(instance)} not in enum [${sch.enum.join(', ')}]`);
  }
  if (typeof instance === 'string') {
    if (sch.minLength !== undefined && instance.length < sch.minLength) {
      errors.push(`${loc}: string length ${instance.length} < minLength ${sch.minLength}`);
    }
    if (sch.pattern && !new RegExp(sch.pattern).test(instance)) {
      errors.push(`${loc}: string ${JSON.stringify(instance)} fails pattern /${sch.pattern}/`);
    }
  }
  if (Array.isArray(instance)) {
    if (sch.minItems !== undefined && instance.length < sch.minItems) {
      errors.push(`${loc}: array length ${instance.length} < minItems ${sch.minItems}`);
    }
    if (sch.items) {
      instance.forEach((item, idx) => {
        errors.push(...validateSchema(item, sch.items, `${loc}[${idx}]`));
      });
    }
  }
  if (typeof instance === 'object' && !Array.isArray(instance)) {
    if (sch.required) {
      for (const key of sch.required) {
        if (!(key in instance)) errors.push(`${loc}: missing required property "${key}"`);
      }
    }
    if (sch.additionalProperties === false && sch.properties) {
      for (const key of Object.keys(instance)) {
        if (!(key in sch.properties)) errors.push(`${loc}: disallowed additional property "${key}"`);
      }
    }
    if (sch.properties) {
      for (const [key, propSchema] of Object.entries(sch.properties)) {
        if (key in instance) {
          errors.push(...validateSchema(instance[key], propSchema, `${loc}.${key}`));
        }
      }
    }
  }
  return errors;
}

test('ai-crawlers-reference.json passes strict Draft 2020-12 JSON Schema validation', () => {
  const errors = validateSchema(data, schema);
  assert.deepEqual(errors, [], `Schema validation errors:\n${errors.join('\n')}`);
});

test('contains all 16 required AI and search crawlers with unique ids and tokens', () => {
  assert.equal(data.crawlers.length, 16, 'Expected exact 16 canonical crawlers');
  const tokens = data.crawlers.map((c) => c.token);
  const ids = data.crawlers.map((c) => c.id);
  assert.equal(new Set(tokens).size, 16, 'Duplicate crawler tokens detected');
  assert.equal(new Set(ids).size, 16, 'Duplicate crawler ids detected');
  for (const reqToken of REQUIRED_16_TOKENS) {
    assert.ok(tokens.includes(reqToken), `Missing required crawler token: ${reqToken}`);
  }
});

test('strict classification invariants: training vs retrieval vs policy-token-only', () => {
  const byToken = new Map(data.crawlers.map((c) => [c.token, c]));
  assert.equal(byToken.get('Google-Extended').isPolicyTokenOnly, true);
  assert.equal(byToken.get('Google-Extended').ipRangesUrl, null);
  assert.equal(byToken.get('Applebot-Extended').isPolicyTokenOnly, true);
  assert.equal(byToken.get('Applebot-Extended').ipRangesUrl, null);
  assert.equal(byToken.get('OAI-SearchBot').category, 'live_retrieval');
  assert.equal(byToken.get('ChatGPT-User').category, 'user_triggered_fetch');
  assert.equal(byToken.get('GPTBot').category, 'model_training');
  assert.equal(byToken.get('PerplexityBot').category, 'live_retrieval');
  assert.equal(byToken.get('Perplexity-User').category, 'user_triggered_fetch');
  assert.equal(byToken.get('Claude-SearchBot').category, 'live_retrieval');
  assert.equal(byToken.get('Claude-User').category, 'user_triggered_fetch');
  assert.equal(byToken.get('ClaudeBot').category, 'model_training');
  assert.equal(byToken.get('Googlebot').category, 'search_index');
  assert.equal(byToken.get('Applebot').category, 'search_index');
  assert.equal(byToken.get('Bingbot').category, 'search_index');
});

test('strict hygiene on crawler reference data and schema', () => {
  const stalePriceRe = new RegExp('\\x24950|\\b950\\s*USD\\b', 'i');
  for (const [label, raw] of [['data', dataRaw], ['schema', schemaRaw]]) {
    assert.equal((raw.match(/[\u2013\u2014]/g) || []).length, 0, `${label} contains em/en-dash`);
    assert.equal(stalePriceRe.test(raw), false, `${label} contains legacy stale price`);
    assert.equal(
      /\b(sk_live_|rk_live_|whsec_|ghp_|xoxb-|AIza[0-9A-Za-z_-]{20,}|Bearer\s+[A-Za-z0-9._-]{20,})/.test(raw),
      false,
      `${label} contains secret pattern`,
    );
  }
});

test(
  'all unique officialDocsUrl and ipRangesUrl endpoints return live HTTP 200 (0 hallucinated URLs)',
  { skip: process.env.OFFLINE_ONLY === '1' },
  async () => {
    const docUrls = [...new Set(data.crawlers.map((c) => c.officialDocsUrl))];
    const ipUrls = [...new Set(data.crawlers.map((c) => c.ipRangesUrl).filter(Boolean))];

    await Promise.all(
      docUrls.map(async (u) => {
        const res = await fetch(u, {
          redirect: 'follow',
          signal: AbortSignal.timeout(10000),
          headers: { 'User-Agent': 'Mozilla/5.0 (compatible; CitedMetricsCheck/1.0)' },
        });
        assert.equal(res.status, 200, `officialDocsUrl failed HTTP 200: ${u} -> ${res.status}`);
      }),
    );

    await Promise.all(
      ipUrls.map(async (u) => {
        const res = await fetch(u, {
          redirect: 'follow',
          signal: AbortSignal.timeout(10000),
          headers: { 'User-Agent': 'Mozilla/5.0 (compatible; CitedMetricsCheck/1.0)' },
        });
        assert.equal(res.status, 200, `ipRangesUrl failed HTTP 200: ${u} -> ${res.status}`);
        const json = await res.json();
        assert.ok(
          Array.isArray(json.prefixes) && json.prefixes.length > 0,
          `ipRangesUrl missing non-empty prefixes[]: ${u}`,
        );
      }),
    );
  },
);
