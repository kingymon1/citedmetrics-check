import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { execFileSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ENTRY_PATH = fs.existsSync(path.join(HERE, 'action-entry.mjs'))
  ? path.join(HERE, 'action-entry.mjs')
  : path.resolve(HERE, '../src/action-entry.mjs');
const ACTION_YML_PATH = fs.existsSync(path.join(HERE, 'action.yml'))
  ? path.join(HERE, 'action.yml')
  : path.resolve(HERE, '../action.yml');

const {
  formatStepSummaryMarkdown,
  getActionInput,
  normalizeAuditReport,
  parseBoolInput,
  runAction,
  scoreToGrade,
} = await import(pathToFileURL(ENTRY_PATH).href);

function makeHealthyReport(overrides = {}) {
  return {
    ok: true,
    url: 'https://citedmetrics.com/',
    score: 100,
    grade: 'A',
    verdict: 'Strong',
    breakdown: { robots: 25, schema: 25, ssr: 20, meta: 20, llmsTxt: 10 },
    robots: {
      allowsAi: true,
      retrievalAllowed: true,
      trainingAllowed: true,
      bots: [
        { bot: 'OAI-SearchBot', allowed: true },
        { bot: 'ChatGPT-User', allowed: true },
        { bot: 'PerplexityBot', allowed: true },
        { bot: 'Perplexity-User', allowed: true },
        { bot: 'Claude-SearchBot', allowed: true },
        { bot: 'Googlebot', allowed: true },
        { bot: 'GPTBot', allowed: true },
        { bot: 'Google-Extended', allowed: true },
        { bot: 'ClaudeBot', allowed: true },
        { bot: 'CCBot', allowed: true },
      ],
    },
    schema: { hasJsonLd: true, hasCommercialSchema: true, commercialTypes: ['Organization', 'Service'] },
    llmsTxt: { present: true, lines: 42 },
    ...overrides,
  };
}

function parseGithubOutputFile(filePath) {
  const raw = fs.readFileSync(filePath, 'utf8');
  const lines = raw.split(/\r?\n/);
  const out = {};
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    if (!line) continue;
    const heredoc = line.match(/^([^=]+)<<(.+)$/);
    if (heredoc) {
      const [, key, delim] = heredoc;
      const body = [];
      i += 1;
      while (i < lines.length && lines[i] !== delim) {
        body.push(lines[i]);
        i += 1;
      }
      out[key] = body.join('\n');
    } else {
      const idx = line.indexOf('=');
      if (idx > 0) out[line.slice(0, idx)] = line.slice(idx + 1);
    }
  }
  return out;
}

test('getActionInput and parseBoolInput handle GitHub hyphenated and underscored keys', () => {
  assert.equal(getActionInput('min-score', '70', { 'INPUT_MIN-SCORE': '85' }), '85');
  assert.equal(getActionInput('min-score', '70', { INPUT_MIN_SCORE: '90' }), '90');
  assert.equal(getActionInput('min-score', '70', {}), '70');
  assert.equal(parseBoolInput('true', false), true);
  assert.equal(parseBoolInput('FALSE', true), false);
  assert.equal(scoreToGrade(96), 'A');
  assert.equal(scoreToGrade(82), 'B');
  assert.equal(scoreToGrade(70), 'C');
  assert.equal(scoreToGrade(55), 'D');
  assert.equal(scoreToGrade(30), 'F');
});

test('normalizeAuditReport handles bot maps, blocked retrieval bots, and missing optional fields', () => {
  const norm = normalizeAuditReport({
    url: 'https://example.com/',
    score: 82,
    robots: {
      bots: {
        'OAI-SearchBot': { allowed: false },
        'ChatGPT-User': { allowed: true },
        PerplexityBot: { allowed: true },
        'Perplexity-User': { allowed: true },
        'Claude-SearchBot': { allowed: true },
        Googlebot: { allowed: true },
        GPTBot: { allowed: false },
        'Google-Extended': { allowed: true },
        ClaudeBot: { allowed: true },
        CCBot: { allowed: true },
      },
    },
    schema: { hasCommercialSchema: false },
    llmsTxt: { present: false },
  });

  assert.equal(norm.score, 82);
  assert.equal(norm.grade, 'B');
  assert.equal(norm.retrievalAllowed, false);
  assert.deepEqual(norm.blockedRetrievalBots, ['OAI-SearchBot']);
  assert.equal(norm.trainingAllowed, false);
  assert.deepEqual(norm.blockedTrainingBots, ['GPTBot']);
  assert.equal(norm.commercialSchema, false);
  assert.equal(norm.llmsTxt, false);
});

test('runAction PASS writes all 7 outputs and Markdown table to GITHUB_OUTPUT and GITHUB_STEP_SUMMARY', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cm-act-pass-'));
  const outputFile = path.join(tmpDir, 'gh-output.txt');
  const summaryFile = path.join(tmpDir, 'gh-summary.md');
  fs.writeFileSync(outputFile, '', 'utf8');
  fs.writeFileSync(summaryFile, '', 'utf8');

  const logs = [];
  const res = await runAction({
    env: {
      INPUT_URL: 'https://citedmetrics.com/',
      'INPUT_MIN-SCORE': '70',
      'INPUT_FAIL-ON-BLOCKED-RETRIEVAL': 'true',
      'INPUT_TIMEOUT-MS': '10000',
      GITHUB_OUTPUT: outputFile,
      GITHUB_STEP_SUMMARY: summaryFile,
    },
    runAudit: async () => makeHealthyReport(),
    logger: { log: (m) => logs.push(m), error: (m) => logs.push(m) },
  });

  assert.equal(res.ok, true);
  assert.equal(res.exitCode, 0);

  const outputs = parseGithubOutputFile(outputFile);
  assert.equal(outputs.score, '100');
  assert.equal(outputs.grade, 'A');
  assert.equal(outputs['retrieval-allowed'], 'true');
  assert.equal(outputs['training-allowed'], 'true');
  assert.equal(outputs['commercial-schema'], 'true');
  assert.equal(outputs['llms-txt'], 'true');
  assert.equal(JSON.parse(outputs['report-json']).score, 100);

  const summary = fs.readFileSync(summaryFile, 'utf8');
  assert.ok(summary.includes('ACRS v1.0) - PASS'));
  assert.ok(summary.includes('| **Total ACRS v1.0 Score** | **100** | **100** | **PASS** |'));
  assert.equal(/[\u2013\u2014]/.test(summary), false);
  assert.ok(logs.some((l) => l.startsWith('::notice::')));

  fs.rmSync(tmpDir, { recursive: true, force: true });
});

test('runAction fails with exitCode 1 on score < min-score while still emitting outputs and summary', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cm-act-min-'));
  const outputFile = path.join(tmpDir, 'gh-output.txt');
  const summaryFile = path.join(tmpDir, 'gh-summary.md');
  fs.writeFileSync(outputFile, '', 'utf8');
  fs.writeFileSync(summaryFile, '', 'utf8');

  const errors = [];
  const res = await runAction({
    env: {
      INPUT_URL: 'https://example.com/',
      'INPUT_MIN-SCORE': '80',
      'INPUT_FAIL-ON-BLOCKED-RETRIEVAL': 'true',
      GITHUB_OUTPUT: outputFile,
      GITHUB_STEP_SUMMARY: summaryFile,
    },
    runAudit: async () => makeHealthyReport({ url: 'https://example.com/', score: 55, grade: 'D' }),
    logger: { log: () => {}, error: (m) => errors.push(m) },
  });

  assert.equal(res.ok, false);
  assert.equal(res.exitCode, 1);
  assert.equal(parseGithubOutputFile(outputFile).score, '55');
  assert.ok(fs.readFileSync(summaryFile, 'utf8').includes('Gate Failures'));
  assert.ok(errors.some((e) => e.includes('below required min-score 80')));

  fs.rmSync(tmpDir, { recursive: true, force: true });
});

test('runAction enforces fail-on-blocked-retrieval gate strictly when true and allows when false', async () => {
  const blockedReport = makeHealthyReport({
    score: 88,
    grade: 'B',
    robots: {
      retrievalAllowed: false,
      trainingAllowed: true,
      bots: [
        { bot: 'OAI-SearchBot', allowed: false },
        { bot: 'PerplexityBot', allowed: true },
        { bot: 'GPTBot', allowed: true },
      ],
    },
  });

  const failed = await runAction({
    env: {
      INPUT_URL: 'https://blocked.example/',
      'INPUT_MIN-SCORE': '70',
      'INPUT_FAIL-ON-BLOCKED-RETRIEVAL': 'true',
    },
    runAudit: async () => blockedReport,
    logger: { log: () => {}, error: () => {} },
  });
  assert.equal(failed.ok, false);
  assert.equal(failed.exitCode, 1);
  assert.equal(failed.outputs['retrieval-allowed'], 'false');

  const allowedWhenDisabled = await runAction({
    env: {
      INPUT_URL: 'https://blocked.example/',
      'INPUT_MIN-SCORE': '70',
      'INPUT_FAIL-ON-BLOCKED-RETRIEVAL': 'false',
    },
    runAudit: async () => blockedReport,
    logger: { log: () => {}, error: () => {} },
  });
  assert.equal(allowedWhenDisabled.ok, true);
  assert.equal(allowedWhenDisabled.exitCode, 0);
});

test('runAction validates inputs and surfaces SSRF/audit errors cleanly', async () => {
  const missingUrl = await runAction({
    env: {},
    logger: { log: () => {}, error: () => {} },
  });
  assert.equal(missingUrl.exitCode, 1);
  assert.match(missingUrl.error, /url/i);

  const badMin = await runAction({
    env: { INPUT_URL: 'https://example.com', 'INPUT_MIN-SCORE': '150' },
    logger: { log: () => {}, error: () => {} },
  });
  assert.equal(badMin.exitCode, 1);
  assert.match(badMin.error, /min-score/i);

  const ssrfBlocked = await runAction({
    env: { INPUT_URL: 'http://169.254.169.254/latest/meta-data/' },
    runAudit: async () => ({ ok: false, error: 'ssrf_blocked', message: 'Link-local IP blocked' }),
    logger: { log: () => {}, error: () => {} },
  });
  assert.equal(ssrfBlocked.exitCode, 1);
  assert.match(ssrfBlocked.error, /Link-local IP blocked/);
});

test('action-entry.mjs invokes a child CLI script end-to-end and populates GITHUB_OUTPUT + GITHUB_STEP_SUMMARY', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cm-act-e2e-'));
  const fakeCli = path.join(tmpDir, 'mock-cli.mjs');
  const outputFile = path.join(tmpDir, 'gh-output.txt');
  const summaryFile = path.join(tmpDir, 'gh-summary.md');
  fs.writeFileSync(outputFile, '', 'utf8');
  fs.writeFileSync(summaryFile, '', 'utf8');
  fs.writeFileSync(
    fakeCli,
    `#!/usr/bin/env node\nconsole.log(JSON.stringify(${JSON.stringify(makeHealthyReport({ score: 94, grade: 'A' }))}));\n`,
    'utf8'
  );

  const res = await runAction({
    env: {
      INPUT_URL: 'https://citedmetrics.com/',
      'INPUT_MIN-SCORE': '90',
      'INPUT_FAIL-ON-BLOCKED-RETRIEVAL': 'true',
      GITHUB_OUTPUT: outputFile,
      GITHUB_STEP_SUMMARY: summaryFile,
    },
    cliPath: fakeCli,
    logger: { log: () => {}, error: () => {} },
  });
  assert.equal(res.ok, true);
  assert.equal(res.exitCode, 0);
  assert.equal(parseGithubOutputFile(outputFile).score, '94');

  // Verify standalone subprocess execution handles missing url with exit 1
  let failedExit = 0;
  try {
    execFileSync(process.execPath, [ENTRY_PATH], {
      env: { ...process.env, INPUT_URL: '' },
      stdio: 'pipe',
    });
  } catch (err) {
    failedExit = err.status;
  }
  assert.equal(failedExit, 1);

  fs.rmSync(tmpDir, { recursive: true, force: true });
});

test('action.yml declares all required inputs, outputs, and node20 main entrypoint cleanly', () => {
  const yml = fs.readFileSync(ACTION_YML_PATH, 'utf8');
  assert.equal(/[\u2013\u2014]/.test(yml), false, 'action.yml must have 0 em/en-dashes');
  for (const key of ['url:', 'min-score:', 'fail-on-blocked-retrieval:', 'timeout-ms:']) {
    assert.ok(yml.includes(key), `action.yml missing input ${key}`);
  }
  for (const out of [
    'score:',
    'grade:',
    'retrieval-allowed:',
    'training-allowed:',
    'commercial-schema:',
    'llms-txt:',
    'report-json:',
  ]) {
    assert.ok(yml.includes(out), `action.yml missing output ${out}`);
  }
  assert.ok(yml.includes("using: 'node20'"));
  assert.ok(yml.includes("main: 'src/action-entry.mjs'"));

  const md = formatStepSummaryMarkdown(normalizeAuditReport(makeHealthyReport()), {
    minScore: 70,
    failOnBlockedRetrieval: true,
    passed: true,
  });
  assert.ok(md.includes('https://citedmetrics.com/check/?domain=citedmetrics.com'));
  assert.ok(md.includes('https://citedmetrics.com/proof-report/'));
  assert.ok(md.includes('citedmetrics.com/methodology/'));
});
