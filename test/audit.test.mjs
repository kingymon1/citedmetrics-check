import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { auditDomain, TOOL_VERSION } from '../src/audit.mjs';
import { COMMERCIAL_SCHEMA_TYPES, analyzeHtml } from '../src/schema.mjs';
import {
  buildWebScorecardUrl,
  formatMarkdown,
  formatTerminal,
  PROOF_REPORT_URL,
  METHODOLOGY_URL,
} from '../src/formatters.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const BIN_PATH = path.resolve(__dirname, '../bin/citedmetrics-check.mjs');

const PUBLIC_LOOKUP = async () => [{ address: '93.184.216.34', family: 4 }];

function makeFetch(routeMap) {
  return async (url) => {
    const spec = routeMap[url];
    if (!spec) {
      return {
        status: 404,
        ok: false,
        headers: { get: () => 'text/plain' },
        text: async () => 'Not Found',
      };
    }
    const headersMap = new Map(
      Object.entries(spec.headers || { 'content-type': 'text/html; charset=utf-8' }).map(([k, v]) => [
        k.toLowerCase(),
        v,
      ]),
    );
    return {
      status: spec.status ?? 200,
      ok: (spec.status ?? 200) >= 200 && (spec.status ?? 200) < 300,
      headers: { get: (k) => headersMap.get(k.toLowerCase()) || null },
      text: async () => spec.body || '',
    };
  };
}

function makeRichWords(count) {
  return Array.from({ length: count }, (_, i) => `word${i + 1}`).join(' ');
}

test('ACRS v1.0 exact 100/100 score on fully compliant site', async () => {
  const html = `<!doctype html>
<html lang="en">
<head>
  <title>Acme AI Visibility Platform for B2B Teams</title>
  <meta name="description" content="Acme helps B2B engineering teams monitor structured data, crawler access, and AI search citations reliably." />
  <link rel="canonical" href="https://acme.example.com/" />
  <meta property="og:title" content="Acme Platform" />
  <meta property="og:description" content="AI search engineering for B2B teams." />
  <meta property="og:image" content="https://acme.example.com/og.png" />
  <script type="application/ld+json">{"@context":"https://schema.org","@graph":[{"@type":"Organization","name":"Acme"},{"@type":"Service","name":"Acme GEO"},{"@type":"Offer","price":"1500"}]}</script>
</head>
<body>
  <h1>Acme AI Search Visibility</h1>
  <p>${makeRichWords(220)}</p>
</body>
</html>`;

  const fetchImpl = makeFetch({
    'https://acme.example.com/': { status: 200, body: html },
    'https://acme.example.com/robots.txt': {
      status: 200,
      headers: { 'content-type': 'text/plain' },
      body: 'User-agent: *\nAllow: /\n',
    },
    'https://acme.example.com/llms.txt': {
      status: 200,
      headers: { 'content-type': 'text/markdown' },
      body: '# Acme\n> B2B platform.\n- [Docs](https://acme.example.com/docs)\n',
    },
  });

  const report = await auditDomain('acme.example.com', { fetchImpl, lookup: PUBLIC_LOOKUP });
  assert.equal(report.score, 100);
  assert.equal(report.grade, 'A');
  assert.equal(report.breakdown.robots.earned, 25);
  assert.equal(report.breakdown.schema.earned, 25);
  assert.equal(report.breakdown.ssr.earned, 20);
  assert.equal(report.breakdown.meta.earned, 20);
  assert.equal(report.breakdown.llmsTxt.earned, 10);
  assert.equal(report.policy.retrievalAllowed, true);
  assert.equal(report.policy.trainingAllowed, true);
  assert.equal(report.fixes.length, 0);

  assert.equal(report.scorecardUrl, 'https://citedmetrics.com/check/?domain=acme.example.com');
  assert.equal(report.proofReportUrl, PROOF_REPORT_URL);
  assert.equal(report.methodologyUrl, METHODOLOGY_URL);

  const md = formatMarkdown(report);
  assert.ok(md.includes('**100/100 (Grade A)**'));
  assert.ok(md.includes('https://citedmetrics.com/check/?domain=acme.example.com'));
  assert.ok(md.includes('https://citedmetrics.com/proof-report/'));
  assert.ok(md.includes('https://citedmetrics.com/methodology/'));

  const term = formatTerminal(report, { color: false });
  assert.ok(term.includes('100/100 (Grade A)'));
  assert.ok(term.includes('Web Scorecard: https://citedmetrics.com/check/?domain=acme.example.com'));
  assert.ok(term.includes('Proof Report:  https://citedmetrics.com/proof-report/'));
  assert.ok(term.includes('Methodology:   https://citedmetrics.com/methodology/'));

  const colorTerm = formatTerminal(report, { color: true });
  assert.ok(colorTerm.includes('https://citedmetrics.com/check/?domain=acme.example.com'));
  assert.ok(colorTerm.includes('https://citedmetrics.com/proof-report/'));
});

test('buildWebScorecardUrl handles explicit domain, finalUrl fallback, uppercase hosts, and empty reports', () => {
  assert.equal(
    buildWebScorecardUrl({ domain: 'CitedMetrics.COM.' }),
    'https://citedmetrics.com/check/?domain=citedmetrics.com',
  );
  assert.equal(
    buildWebScorecardUrl({ finalUrl: 'https://Docs.Example.com/pricing?utm=1' }),
    'https://citedmetrics.com/check/?domain=docs.example.com',
  );
  assert.equal(
    buildWebScorecardUrl({ scorecardUrl: 'https://citedmetrics.com/check/?domain=custom.example' }),
    'https://citedmetrics.com/check/?domain=custom.example',
  );
  assert.equal(buildWebScorecardUrl({}), 'https://citedmetrics.com/check/');
});

test('ACRS v1.0 exact 0/100 score on blocked JS shell with HTML soft-404 llms.txt', async () => {
  const html = '<!doctype html><html><head><title>App</title></head><body><div id="root"></div></body></html>';

  const fetchImpl = makeFetch({
    'https://blocked.example.com/': { status: 200, body: html },
    'https://blocked.example.com/robots.txt': {
      status: 200,
      headers: { 'content-type': 'text/plain' },
      body: 'User-agent: *\nDisallow: /\n',
    },
    'https://blocked.example.com/llms.txt': {
      status: 200,
      headers: { 'content-type': 'text/html' },
      body: '<!doctype html><html><body>Not found</body></html>',
    },
  });

  const report = await auditDomain('https://blocked.example.com/', { fetchImpl, lookup: PUBLIC_LOOKUP });
  assert.equal(report.score, 0);
  assert.equal(report.grade, 'F');
  assert.equal(report.policy.retrievalAllowed, false);
  assert.equal(report.checks.llmsTxt.present, false);
  assert.equal(report.checks.llmsTxt.isSoft404Html, true);
  assert.equal(report.checks.ssr.likelyJsShell, true);
  assert.equal(report.fixes.length, 5);
});

test('All commercial business schema types, rich Organization, prefixes, and @graph arrays are recognized accurately', () => {
  assert.ok(COMMERCIAL_SCHEMA_TYPES.size >= 100);
  for (const type of COMMERCIAL_SCHEMA_TYPES) {
    const parsed = analyzeHtml(
      `<html><head><script type="application/ld+json">{"@context":"https://schema.org","@type":"${type}"}</script></head><body></body></html>`,
    );
    assert.equal(parsed.schema.hasCommercialSchema, true, `Expected ${type} to count as commercial schema`);
    assert.deepEqual(parsed.schema.commercialTypes, [type]);
  }
  const richOrg = analyzeHtml(
    `<html><head><script type="application/ld+json; charset=utf-8">{"@context":"https://schema.org","@type":"Organization","name":"Summit Co","telephone":"+1-512-555-0100","address":{"@type":"PostalAddress","addressLocality":"Austin"}}</script></head><body></body></html>`,
  );
  assert.equal(richOrg.schema.hasCommercialSchema, true);
  const stubOrg = analyzeHtml(
    `<html><head><script type="application/ld+json">{"@type":"Organization","name":"Stub"}</script></head><body></body></html>`,
  );
  assert.equal(stubOrg.schema.hasCommercialSchema, false);
  const prefixed = analyzeHtml(
    `<html><head><script type="application/ld+json"><!-- {"@context":"http://schema.org","@type":["schema:Organization","schema:LocalBusiness"],"name":"Craft",} --></script></head><body></body></html>`,
  );
  assert.equal(prefixed.schema.hasCommercialSchema, true);
  assert.equal(prefixed.schema.parseErrors, 0);
});

test('CLI subprocess handles --version, --help, and blocks SSRF with exit code 2', () => {
  const version = execFileSync(process.execPath, [BIN_PATH, '--version'], { encoding: 'utf8' }).trim();
  assert.equal(version, TOOL_VERSION);

  const help = execFileSync(process.execPath, [BIN_PATH, '--help'], { encoding: 'utf8' });
  assert.ok(help.includes('--min-score'));
  assert.ok(help.includes('--fail-on-blocked-retrieval'));

  let ssrfExit = 0;
  try {
    execFileSync(process.execPath, [BIN_PATH, 'http://169.254.169.254/latest/meta-data/', '--json'], {
      encoding: 'utf8',
    });
  } catch (err) {
    ssrfExit = err.status;
    const body = JSON.parse(err.stdout);
    assert.equal(body.ok, false);
    assert.equal(body.code, 'unsafe_host');
  }
  assert.equal(ssrfExit, 2);
});
