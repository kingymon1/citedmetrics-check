#!/usr/bin/env node
// Zero-dependency GitHub Marketplace Action entrypoint for citedmetrics-check (ACRS v1.0).
// Uses pure Node 20+ built-ins only (no @actions/core required).
// Supports invoking bin/citedmetrics-check.mjs --json or an injected audit function for tests.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);
const HERE = path.dirname(fileURLToPath(import.meta.url));

export const RETRIEVAL_BOT_TOKENS = [
  'OAI-SearchBot',
  'ChatGPT-User',
  'PerplexityBot',
  'Perplexity-User',
  'Claude-SearchBot',
  'Googlebot',
];

export const TRAINING_BOT_TOKENS = [
  'GPTBot',
  'Google-Extended',
  'ClaudeBot',
  'CCBot',
];

/**
 * Reads a GitHub Actions input from process.env (GitHub preserves hyphens in INPUT_<NAME>,
 * e.g. INPUT_MIN-SCORE; also falls back to underscored INPUT_MIN_SCORE for local shells).
 */
export function getActionInput(name, fallback = '', env = process.env) {
  const upper = String(name || '').trim().toUpperCase();
  const hyphenKey = `INPUT_${upper.replace(/\s+/g, '_')}`;
  const underscoreKey = `INPUT_${upper.replace(/[\s-]+/g, '_')}`;
  const raw = env[hyphenKey] ?? env[underscoreKey];
  if (raw === undefined || raw === null || String(raw).trim() === '') {
    return fallback;
  }
  return String(raw).trim();
}

export function parseBoolInput(value, fallback = false) {
  if (typeof value === 'boolean') return value;
  const s = String(value ?? '').trim().toLowerCase();
  if (['true', '1', 'yes', 'y', 'on'].includes(s)) return true;
  if (['false', '0', 'no', 'n', 'off'].includes(s)) return false;
  return fallback;
}

export function scoreToGrade(score) {
  const n = Number(score);
  if (!Number.isFinite(n)) return 'F';
  if (n >= 90) return 'A';
  if (n >= 80) return 'B';
  if (n >= 70) return 'C';
  if (n >= 50) return 'D';
  return 'F';
}

function escapeCommandData(str) {
  return String(str ?? '')
    .replace(/%/g, '%25')
    .replace(/\r/g, '%0D')
    .replace(/\n/g, '%0A');
}

function escapeMdCell(str) {
  return String(str ?? '').replace(/\|/g, '\\|').replace(/\r?\n/g, ' ');
}

/**
 * Writes key/value pairs to $GITHUB_OUTPUT using collision-safe heredoc delimiters.
 */
export function writeGithubOutput(outputs, outputFile = process.env.GITHUB_OUTPUT) {
  if (!outputFile) return false;
  const lines = [];
  for (const [key, val] of Object.entries(outputs)) {
    const strVal = String(val ?? '');
    if (strVal.includes('\n') || strVal.includes('\r')) {
      const delim = `EOF_${crypto.randomBytes(8).toString('hex')}`;
      lines.push(`${key}<<${delim}`, strVal, delim);
    } else {
      lines.push(`${key}=${strVal}`);
    }
  }
  fs.appendFileSync(outputFile, `${lines.join('\n')}\n`, 'utf8');
  return true;
}

/**
 * Appends Markdown summary content to $GITHUB_STEP_SUMMARY.
 */
export function writeGithubStepSummary(markdown, summaryFile = process.env.GITHUB_STEP_SUMMARY) {
  if (!summaryFile) return false;
  fs.appendFileSync(summaryFile, `${String(markdown || '').trimEnd()}\n\n`, 'utf8');
  return true;
}

function extractScoreNum(...vals) {
  for (const v of vals) {
    if (typeof v === 'number' && Number.isFinite(v)) return v;
    if (v && typeof v === 'object' && typeof v.earned === 'number' && Number.isFinite(v.earned)) {
      return v.earned;
    }
  }
  return 0;
}

function extractBotMap(raw) {
  const map = new Map();
  const sources = [
    raw?.robots?.bots,
    raw?.robots?.crawlers,
    raw?.robots?.verdicts,
    raw?.checks?.robots?.bots,
    raw?.checks?.robots?.crawlers,
    raw?.bots,
    raw?.crawlers,
  ];
  for (const src of sources) {
    if (!src) continue;
    if (Array.isArray(src)) {
      for (const item of src) {
        const name = item?.bot || item?.token || item?.userAgent || item?.name;
        if (!name) continue;
        const allowed =
          typeof item.allowed === 'boolean'
            ? item.allowed
            : typeof item.allow === 'boolean'
              ? item.allow
              : String(item.status || item.verdict || '').toLowerCase() === 'allowed';
        map.set(String(name).toLowerCase(), { name: String(name), allowed });
      }
    } else if (typeof src === 'object') {
      for (const [k, v] of Object.entries(src)) {
        if (typeof v === 'boolean') {
          map.set(k.toLowerCase(), { name: k, allowed: v });
        } else if (v && typeof v === 'object') {
          const allowed =
            typeof v.allowed === 'boolean'
              ? v.allowed
              : typeof v.allow === 'boolean'
                ? v.allow
                : String(v.status || v.verdict || '').toLowerCase() === 'allowed';
          map.set(k.toLowerCase(), { name: v.bot || v.token || k, allowed });
        }
      }
    }
  }
  return map;
}

/**
 * Normalizes any compatible citedmetrics-check JSON payload into canonical Action outputs.
 */
export function normalizeAuditReport(raw, fallbackUrl = '') {
  if (!raw || typeof raw !== 'object') {
    throw new Error('Audit returned empty or non-object JSON payload.');
  }

  const score = Number(raw.score ?? raw.acrsScore ?? raw.totalScore ?? 0);
  const clampedScore = Number.isFinite(score) ? Math.max(0, Math.min(100, Math.round(score))) : 0;
  const grade = String(raw.grade || scoreToGrade(clampedScore));
  const verdict = String(
    raw.verdict || (clampedScore >= 80 ? 'Strong' : clampedScore >= 50 ? 'Moderate' : 'Weak')
  );
  const botMap = extractBotMap(raw);

  const retrievalBots = RETRIEVAL_BOT_TOKENS.map((token) => {
    const found = botMap.get(token.toLowerCase());
    return { token, allowed: found ? found.allowed : null };
  });
  const trainingBots = TRAINING_BOT_TOKENS.map((token) => {
    const found = botMap.get(token.toLowerCase());
    return { token, allowed: found ? found.allowed : null };
  });

  const knownRetrieval = retrievalBots.filter((b) => b.allowed !== null);
  const blockedRetrievalBots = knownRetrieval.filter((b) => !b.allowed).map((b) => b.token);
  const retrievalAllowed =
    typeof raw.retrievalAllowed === 'boolean'
      ? raw.retrievalAllowed
      : typeof raw?.robots?.retrievalAllowed === 'boolean'
        ? raw.robots.retrievalAllowed
        : knownRetrieval.length > 0
          ? blockedRetrievalBots.length === 0
          : Boolean(raw?.robots?.allowsAi ?? raw?.robots?.ok ?? false);

  const knownTraining = trainingBots.filter((b) => b.allowed !== null);
  const blockedTrainingBots = knownTraining.filter((b) => !b.allowed).map((b) => b.token);
  const trainingAllowed =
    typeof raw.trainingAllowed === 'boolean'
      ? raw.trainingAllowed
      : typeof raw?.robots?.trainingAllowed === 'boolean'
        ? raw.robots.trainingAllowed
        : knownTraining.length > 0
          ? blockedTrainingBots.length === 0
          : Boolean(raw?.robots?.allowsTraining ?? retrievalAllowed);

  const commercialSchema = Boolean(
    raw.commercialSchema ??
      raw.hasCommercialSchema ??
      raw?.schema?.hasCommercialSchema ??
      raw?.schema?.commercial ??
      (Array.isArray(raw?.schema?.commercialTypes) && raw.schema.commercialTypes.length > 0)
  );

  const llmsTxt = Boolean(
    raw.llmsTxt === true ||
      raw.hasLlmsTxt === true ||
      raw?.llmsTxt?.present === true ||
      raw?.llmsTxt?.found === true ||
      raw?.llmsTxt?.ok === true ||
      raw?.llms?.present === true
  );

  const breakdown = {
    robots: extractScoreNum(raw?.scores?.robots, raw?.breakdown?.robots, raw?.robots?.score),
    schema: extractScoreNum(raw?.scores?.schema, raw?.breakdown?.schema, raw?.schema?.score),
    ssr: extractScoreNum(raw?.scores?.ssr, raw?.breakdown?.ssr, raw?.ssr?.score),
    meta: extractScoreNum(raw?.scores?.meta, raw?.breakdown?.meta, raw?.meta?.score),
    llmsTxt: extractScoreNum(raw?.scores?.llmsTxt, raw?.breakdown?.llmsTxt, raw?.llmsTxt?.score),
  };

  const auditedUrl = String(raw.url || raw.finalUrl || raw.targetUrl || fallbackUrl);

  return {
    url: auditedUrl,
    score: clampedScore,
    grade,
    verdict,
    retrievalAllowed,
    trainingAllowed,
    blockedRetrievalBots,
    blockedTrainingBots,
    commercialSchema,
    llmsTxt,
    breakdown,
    retrievalBots,
    trainingBots,
    raw,
  };
}

/**
 * Formats a clean GitHub Actions $GITHUB_STEP_SUMMARY Markdown table.
 */
export function formatStepSummaryMarkdown(norm, { minScore, failOnBlockedRetrieval, passed, failureReasons = [] } = {}) {
  const statusBadge = passed ? 'PASS' : 'FAIL';
  const lines = [
    `## CitedMetrics AI Citation Readiness Check (ACRS v1.0) - ${statusBadge}`,
    ``,
    `- **Target:** \`${escapeMdCell(norm.url)}\``,
    `- **Score:** **${norm.score} / 100** (Grade **${escapeMdCell(norm.grade)}** | ${escapeMdCell(norm.verdict)} | Required >= \`${minScore}\`)`,
    `- **Live Retrieval Bots Allowed:** \`${norm.retrievalAllowed}\`${norm.blockedRetrievalBots.length ? ` (Blocked: ${norm.blockedRetrievalBots.join(', ')})` : ''}`,
    `- **Model Training Bots Allowed:** \`${norm.trainingAllowed}\`${norm.blockedTrainingBots.length ? ` (Blocked: ${norm.blockedTrainingBots.join(', ')})` : ''}`,
    `- **Commercial Entity Schema:** \`${norm.commercialSchema}\` | **/llms.txt:** \`${norm.llmsTxt}\``,
    `- **Gate Policy:** \`min-score=${minScore}\`, \`fail-on-blocked-retrieval=${failOnBlockedRetrieval}\``,
    ``,
    `| ACRS v1.0 Dimension | Score | Max | Status |`,
    `| --- | ---: | ---: | --- |`,
    `| AI Crawler Access (robots.txt) | ${norm.breakdown.robots} | 25 | ${norm.retrievalAllowed ? 'Retrieval Allowed' : 'Retrieval Blocked'} |`,
    `| Structured Data & Commercial Schema | ${norm.breakdown.schema} | 25 | ${norm.commercialSchema ? 'Commercial Schema Found' : 'No Commercial Schema'} |`,
    `| Server-Side Rendered HTML (SSR) | ${norm.breakdown.ssr} | 20 | ${norm.breakdown.ssr >= 14 ? 'Readable' : 'Thin HTML'} |`,
    `| Metadata & Canonical Signals | ${norm.breakdown.meta} | 20 | ${norm.breakdown.meta >= 16 ? 'Complete' : 'Incomplete'} |`,
    `| /llms.txt Machine Index | ${norm.breakdown.llmsTxt} | 10 | ${norm.llmsTxt ? 'Present' : 'Missing'} |`,
    `| **Total ACRS v1.0 Score** | **${norm.score}** | **100** | **${statusBadge}** |`,
  ];

  if (failureReasons.length > 0) {
    lines.push('', '### Gate Failures', ...failureReasons.map((r) => `- ${r}`));
  }

  let scorecardHost = '';
  try {
    scorecardHost = new URL(norm.url).hostname.toLowerCase().replace(/\.+$/, '');
  } catch {
    scorecardHost = '';
  }
  const scorecardUrl = scorecardHost
    ? `https://citedmetrics.com/check/?domain=${encodeURIComponent(scorecardHost)}`
    : 'https://citedmetrics.com/check/';

  lines.push(
    '',
    `_Web Scorecard: [${scorecardUrl}](${scorecardUrl}) | Proof Report: [citedmetrics.com/proof-report/](https://citedmetrics.com/proof-report/)_`,
    `_Powered by [citedmetrics-check](https://github.com/kingymon1/citedmetrics-check) (MIT) | Spec: [citedmetrics.com/methodology/](https://citedmetrics.com/methodology/)_`
  );

  return lines.join('\n');
}

function resolveDefaultCliPath() {
  const candidates = [
    path.resolve(HERE, '../bin/citedmetrics-check.mjs'),
    path.resolve(HERE, 'bin/citedmetrics-check.mjs'),
  ];
  for (const c of candidates) {
    if (fs.existsSync(c)) return c;
  }
  return candidates[0];
}

async function defaultRunCliAudit({ url, timeoutMs, cliPath = resolveDefaultCliPath() }) {
  const args = [cliPath, url, '--json', '--timeout', String(timeoutMs)];
  try {
    const { stdout } = await execFileAsync(process.execPath, args, {
      encoding: 'utf8',
      maxBuffer: 4 * 1024 * 1024,
      timeout: Math.max(timeoutMs * 4, 25_000),
    });
    return JSON.parse(stdout.trim());
  } catch (err) {
    const stdout = String(err.stdout || '').trim();
    if (stdout.startsWith('{')) {
      try {
        const parsed = JSON.parse(stdout);
        if (parsed && typeof parsed === 'object' && ('score' in parsed || 'acrsScore' in parsed)) {
          return parsed;
        }
        if (parsed && parsed.error) {
          throw new Error(String(parsed.message || parsed.error));
        }
      } catch (inner) {
        if (inner !== err && inner.message && !inner.message.includes('JSON')) throw inner;
      }
    }
    const detail = String(err.stderr || err.message || 'citedmetrics-check CLI failed').trim();
    throw new Error(detail);
  }
}

/**
 * Executes the GitHub Marketplace Action lifecycle:
 * reads inputs, runs audit, writes all 7 outputs & $GITHUB_STEP_SUMMARY, enforces gates.
 */
export async function runAction({
  env = process.env,
  runAudit = null,
  cliPath = resolveDefaultCliPath(),
  logger = console,
} = {}) {
  const url = getActionInput('url', '', env);
  const minScoreRaw = getActionInput('min-score', '70', env);
  const failOnBlockedRetrieval = parseBoolInput(
    getActionInput('fail-on-blocked-retrieval', 'true', env),
    true
  );
  const timeoutMsRaw = getActionInput('timeout-ms', '10000', env);
  const outputFile = env.GITHUB_OUTPUT || '';
  const summaryFile = env.GITHUB_STEP_SUMMARY || '';

  const minScore = Number(minScoreRaw);
  const timeoutMs = Number(timeoutMsRaw);

  const failHard = (message) => {
    logger.error(`::error::${escapeCommandData(message)}`);
    if (summaryFile) {
      writeGithubStepSummary(
        `## CitedMetrics AI Citation Readiness Check - ERROR\n\n- **Target:** \`${escapeMdCell(url || '(missing)')}\`\n- **Error:** ${escapeMdCell(message)}`,
        summaryFile
      );
    }
    return { ok: false, exitCode: 1, error: message };
  };

  if (!url) {
    return failHard('Input "url" is required (e.g. https://citedmetrics.com).');
  }
  if (!Number.isFinite(minScore) || minScore < 0 || minScore > 100) {
    return failHard(`Input "min-score" must be a number between 0 and 100 (received "${minScoreRaw}").`);
  }
  if (!Number.isFinite(timeoutMs) || timeoutMs < 500 || timeoutMs > 120_000) {
    return failHard(`Input "timeout-ms" must be between 500 and 120000 (received "${timeoutMsRaw}").`);
  }

  let rawReport;
  try {
    rawReport = runAudit
      ? await runAudit({ url, timeoutMs })
      : await defaultRunCliAudit({ url, timeoutMs, cliPath });
  } catch (err) {
    return failHard(`citedmetrics-check failed for "${url}": ${err.message}`);
  }

  if (rawReport && rawReport.ok === false && !('score' in rawReport)) {
    return failHard(
      `citedmetrics-check rejected "${url}": ${rawReport.message || rawReport.error || 'Audit failed'}`
    );
  }

  const norm = normalizeAuditReport(rawReport, url);
  const failureReasons = [];
  if (norm.score < minScore) {
    failureReasons.push(`ACRS v1.0 score ${norm.score}/100 is below required min-score ${minScore}.`);
  }
  if (failOnBlockedRetrieval && !norm.retrievalAllowed) {
    const blockedList = norm.blockedRetrievalBots.length
      ? ` (${norm.blockedRetrievalBots.join(', ')})`
      : '';
    failureReasons.push(
      `Live AI retrieval bots are blocked in robots.txt${blockedList} and fail-on-blocked-retrieval=true.`
    );
  }

  const passed = failureReasons.length === 0;
  const outputs = {
    score: String(norm.score),
    grade: norm.grade,
    'retrieval-allowed': String(norm.retrievalAllowed),
    'training-allowed': String(norm.trainingAllowed),
    'commercial-schema': String(norm.commercialSchema),
    'llms-txt': String(norm.llmsTxt),
    'report-json': JSON.stringify(norm.raw),
  };

  // Always write outputs & job summary BEFORE enforcing exit code so downstream steps can inspect results.
  writeGithubOutput(outputs, outputFile);
  const summaryMd = formatStepSummaryMarkdown(norm, {
    minScore,
    failOnBlockedRetrieval,
    passed,
    failureReasons,
  });
  writeGithubStepSummary(summaryMd, summaryFile);

  if (passed) {
    logger.log(
      `::notice::CitedMetrics ACRS v1.0 PASS for ${escapeCommandData(norm.url)}: ${norm.score}/100 (Grade ${norm.grade}, retrieval-allowed=${norm.retrievalAllowed})`
    );
    return { ok: true, exitCode: 0, outputs, normalized: norm, summaryMd };
  }

  for (const reason of failureReasons) {
    logger.error(`::error::${escapeCommandData(reason)}`);
  }
  return { ok: false, exitCode: 1, outputs, normalized: norm, failureReasons, summaryMd };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  runAction()
    .then((res) => {
      process.exit(res.exitCode);
    })
    .catch((err) => {
      console.error(`::error::${escapeCommandData(err.message || String(err))}`);
      process.exit(1);
    });
}
