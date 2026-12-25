#!/usr/bin/env node
/**
 * bin/citedmetrics-check.mjs
 *
 * Zero-dependency CLI implementing ACRS v1.0 AI Citation Readiness checks.
 * Exit codes:
 *   0 - Audit succeeded and passed all requested thresholds
 *   1 - Audit succeeded but failed --min-score or --fail-on-blocked-retrieval
 *   2 - Usage error, SSRF block, invalid URL, DNS error, or network error
 */

import { auditDomain, TOOL_VERSION } from '../src/audit.mjs';
import { formatJson, formatMarkdown, formatTerminal } from '../src/formatters.mjs';
import { DEFAULT_TIMEOUT_MS } from '../src/ssrf.mjs';

export function parseCliArgs(argv) {
  const opts = {
    target: null,
    json: false,
    markdown: false,
    minScore: null,
    failOnBlockedRetrieval: false,
    timeoutMs: DEFAULT_TIMEOUT_MS,
    noColor: false,
    version: false,
    help: false,
  };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--json') {
      opts.json = true;
    } else if (arg === '--markdown' || arg === '--md') {
      opts.markdown = true;
    } else if (arg === '--fail-on-blocked-retrieval') {
      opts.failOnBlockedRetrieval = true;
    } else if (arg === '--no-color') {
      opts.noColor = true;
    } else if (arg === '-v' || arg === '--version') {
      opts.version = true;
    } else if (arg === '-h' || arg === '--help') {
      opts.help = true;
    } else if (arg === '--min-score') {
      const next = argv[++i];
      const parsed = Number(next);
      if (next === undefined || !Number.isFinite(parsed) || parsed < 0 || parsed > 101) {
        throw new Error(`Invalid --min-score value "${next}". Expected a number between 0 and 100 (101 forces failure).`);
      }
      opts.minScore = parsed;
    } else if (arg.startsWith('--min-score=')) {
      const val = arg.slice('--min-score='.length);
      const parsed = Number(val);
      if (!val || !Number.isFinite(parsed) || parsed < 0 || parsed > 101) {
        throw new Error(`Invalid --min-score value "${val}". Expected a number between 0 and 100 (101 forces failure).`);
      }
      opts.minScore = parsed;
    } else if (arg === '--timeout') {
      const next = argv[++i];
      const parsed = Number(next);
      if (next === undefined || !Number.isFinite(parsed) || parsed < 500 || parsed > 60000) {
        throw new Error(`Invalid --timeout value "${next}". Expected milliseconds between 500 and 60000.`);
      }
      opts.timeoutMs = parsed;
    } else if (arg.startsWith('--timeout=')) {
      const val = arg.slice('--timeout='.length);
      const parsed = Number(val);
      if (!val || !Number.isFinite(parsed) || parsed < 500 || parsed > 60000) {
        throw new Error(`Invalid --timeout value "${val}". Expected milliseconds between 500 and 60000.`);
      }
      opts.timeoutMs = parsed;
    } else if (arg.startsWith('-')) {
      throw new Error(`Unknown option: ${arg}`);
    } else if (!opts.target) {
      opts.target = arg;
    } else {
      throw new Error(`Unexpected positional argument: ${arg}`);
    }
  }
  return opts;
}

function getHelpText() {
  return `citedmetrics-check v${TOOL_VERSION} - Zero-dependency AI Citation Readiness CLI (ACRS v1.0)

Usage:
  citedmetrics-check <domain-or-url> [options]

Options:
  --json                         Output machine-readable JSON report
  --markdown                     Output GitHub-Flavored Markdown report
  --min-score <0-100>            Exit with code 1 if ACRS score is below threshold
  --fail-on-blocked-retrieval    Exit with code 1 if OAI-SearchBot, PerplexityBot, or
                                 Claude-SearchBot is blocked in robots.txt
  --timeout <ms>                 Per-request timeout in ms (500-60000, default: 10000)
  --no-color                     Disable ANSI color codes in terminal output
  -v, --version                  Print version and exit
  -h, --help                     Show this help message

Examples:
  npx citedmetrics-check citedmetrics.com
  npx citedmetrics-check https://example.com --json
  npx citedmetrics-check citedmetrics.com --min-score 80 --fail-on-blocked-retrieval
`;
}

export async function runCli(argv, io = { stdout: process.stdout, stderr: process.stderr }) {
  let opts;
  try {
    opts = parseCliArgs(argv);
  } catch (err) {
    io.stderr.write(`Error: ${err instanceof Error ? err.message : String(err)}\n`);
    return 2;
  }

  if (opts.version) {
    io.stdout.write(`${TOOL_VERSION}\n`);
    return 0;
  }

  if (opts.help) {
    io.stdout.write(getHelpText());
    return 0;
  }

  if (!opts.target) {
    io.stderr.write('Error: Missing <domain-or-url> argument. Run with --help for usage.\n');
    return 2;
  }

  let report;
  try {
    report = await auditDomain(opts.target, { timeoutMs: opts.timeoutMs });
  } catch (err) {
    const code = err?.code || 'audit_error';
    const message = err instanceof Error ? err.message : String(err);
    if (opts.json) {
      io.stdout.write(`${JSON.stringify({ ok: false, error: code, code, message }, null, 2)}\n`);
    } else {
      io.stderr.write(`Error [${code}]: ${message}\n`);
    }
    return 2;
  }

  const gateFailures = [];
  if (opts.minScore !== null && report.score < opts.minScore) {
    gateFailures.push(`ACRS score ${report.score} is below --min-score ${opts.minScore}`);
  }
  if (opts.failOnBlockedRetrieval && !report.policy.retrievalAllowed) {
    gateFailures.push(
      `Live retrieval bots blocked: ${report.policy.blockedRetrievalBots.join(', ')}`,
    );
  }

  const outputReport =
    gateFailures.length > 0 ? { ...report, gatesPassed: false, gateFailures } : { ...report, gatesPassed: true, gateFailures: [] };

  if (opts.json) {
    io.stdout.write(formatJson(outputReport));
  } else if (opts.markdown) {
    io.stdout.write(formatMarkdown(outputReport));
  } else {
    const useColor = !opts.noColor && Boolean(io.stdout.isTTY) && !process.env.NO_COLOR;
    io.stdout.write(formatTerminal(outputReport, { color: useColor }));
  }

  if (gateFailures.length > 0) {
    if (!opts.json) {
      io.stderr.write(`Gate failed: ${gateFailures.join('; ')}\n`);
    }
    return 1;
  }
  return 0;
}

if (process.argv[1] && new URL(`file://${process.argv[1]}`).href === import.meta.url) {
  const code = await runCli(process.argv.slice(2));
  process.exit(code);
}
