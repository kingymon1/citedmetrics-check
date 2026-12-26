/**
 * src/formatters.mjs
 *
 * Terminal, GitHub-Flavored Markdown, and JSON formatters for ACRS v1.0 reports.
 */

export const CHECK_BASE_URL = 'https://citedmetrics.com/check/';
export const PROOF_REPORT_URL = 'https://citedmetrics.com/proof-report/';
export const METHODOLOGY_URL = 'https://citedmetrics.com/methodology/';

export function buildWebScorecardUrl(report) {
  if (report && typeof report.scorecardUrl === 'string' && report.scorecardUrl.trim()) {
    return report.scorecardUrl.trim();
  }
  let host = typeof report?.domain === 'string' ? report.domain.trim().toLowerCase().replace(/\.+$/, '') : '';
  if (!host) {
    const rawUrl = report?.finalUrl || report?.url || '';
    if (typeof rawUrl === 'string' && rawUrl.trim()) {
      try {
        host = new URL(rawUrl.trim()).hostname.toLowerCase().replace(/\.+$/, '');
      } catch {
        host = '';
      }
    }
  }
  if (!host) return CHECK_BASE_URL;
  return `${CHECK_BASE_URL}?domain=${encodeURIComponent(host)}`;
}

export function computeGrade(score) {
  const n = Number(score);
  if (n >= 90) return 'A';
  if (n >= 80) return 'B';
  if (n >= 70) return 'C';
  if (n >= 50) return 'D';
  return 'F';
}

function padRight(str, len) {
  const s = String(str);
  return s.length >= len ? s : s + ' '.repeat(len - s.length);
}

function makeBar(earned, max, width = 16) {
  const ratio = max > 0 ? Math.max(0, Math.min(1, earned / max)) : 0;
  const filled = Math.round(ratio * width);
  return `[${'#'.repeat(filled)}${'-'.repeat(width - filled)}]`;
}

export function formatJson(report) {
  return `${JSON.stringify(report, null, 2)}\n`;
}

export function formatMarkdown(report) {
  const lines = [];
  lines.push(`## AI Citation Readiness Report (ACRS v${report.acrsVersion || '1.0'})`);
  lines.push('');
  lines.push(`- **Target:** \`${report.finalUrl}\` (HTTP ${report.httpStatus}, ${report.durationMs}ms)`);
  lines.push(`- **ACRS Score:** **${report.score}/100 (Grade ${report.grade})** - ${report.verdict}`);
  lines.push(
    `- **Live Retrieval Bots:** ${report.policy.retrievalAllowed ? 'ALLOWED' : `BLOCKED (${report.policy.blockedRetrievalBots.join(', ')})`}`,
  );
  lines.push(
    `- **Model Training Bots:** ${report.policy.trainingAllowed ? 'ALLOWED' : `RESTRICTED (${report.policy.blockedTrainingBots.join(', ')})`}`,
  );
  lines.push('');
  lines.push('### Score Breakdown');
  lines.push('');
  lines.push('| Pillar | Earned | Max | Status |');
  lines.push('| --- | ---: | ---: | --- |');
  lines.push(
    `| AI Crawler Access (\`robots.txt\`) | ${report.breakdown.robots.earned} | ${report.breakdown.robots.max} | ${report.checks.robots.blockedCount === 0 ? 'All 5 scored bots allowed' : `Blocked: ${report.checks.robots.blockedBots.join(', ')}`} |`,
  );
  lines.push(
    `| Commercial JSON-LD Schema | ${report.breakdown.schema.earned} | ${report.breakdown.schema.max} | ${report.checks.schema.hasCommercialSchema ? report.checks.schema.commercialTypes.join(', ') : report.checks.schema.hasAnyJsonLd ? 'Generic JSON-LD only' : 'No JSON-LD found'} |`,
  );
  lines.push(
    `| Server-Rendered HTML (SSR) | ${report.breakdown.ssr.earned} | ${report.breakdown.ssr.max} | ${report.checks.ssr.wordCount} visible SSR words |`,
  );
  lines.push(
    `| Identity Metadata Hygiene | ${report.breakdown.meta.earned} | ${report.breakdown.meta.max} | title=${report.checks.meta.hasTitle ? 'ok' : 'miss'}, desc=${report.checks.meta.hasDescription ? 'ok' : 'miss'}, canonical=${report.checks.meta.hasCanonical ? 'ok' : 'miss'}, og=${report.checks.meta.hasOgComplete ? 'ok' : 'miss'}, h1=${report.checks.meta.singleH1 ? 'ok' : report.checks.ssr.h1Count} |`,
  );
  lines.push(
    `| \`/llms.txt\` Discovery | ${report.breakdown.llmsTxt.earned} | ${report.breakdown.llmsTxt.max} | ${report.checks.llmsTxt.present ? `${report.checks.llmsTxt.lineCount} lines, ${report.checks.llmsTxt.linkCount} links` : 'Not found'} |`,
  );

  lines.push('');
  lines.push('### Scored AI Crawlers (RFC 9309)');
  lines.push('');
  lines.push('| Bot | Category | Weight | Allowed | Matched Rule |');
  lines.push('| --- | --- | ---: | --- | --- |');
  for (const b of report.checks.robots.bots) {
    lines.push(
      `| \`${b.bot}\` | ${b.category} | ${b.weight} | ${b.allowed ? 'PASS' : 'BLOCKED'} | ${b.matchedRule} |`,
    );
  }

  if (report.fixes.length > 0) {
    lines.push('');
    lines.push('### Prioritized Fixes');
    lines.push('');
    for (const f of report.fixes) {
      lines.push(`- **[${f.priority.toUpperCase()}] ${f.title}**: ${f.action}`);
    }
  } else {
    lines.push('');
    lines.push('### Prioritized Fixes');
    lines.push('');
    lines.push('No technical AI-readiness gaps detected.');
  }

  const scorecardUrl = buildWebScorecardUrl(report);
  const proofReportUrl = report.proofReportUrl || PROOF_REPORT_URL;
  const methodologyUrl = report.methodologyUrl || METHODOLOGY_URL;

  lines.push('');
  lines.push(
    `Web Scorecard: [${scorecardUrl}](${scorecardUrl}) | Proof Report: [${proofReportUrl}](${proofReportUrl})`,
  );
  lines.push(
    `Spec: [ACRS v${report.acrsVersion || '1.0'} Methodology](${methodologyUrl}) | Tool: \`citedmetrics-check\` v${report.toolVersion || '1.1.0'}`,
  );
  return `${lines.join('\n')}\n`;
}

export function formatTerminal(report, { color = false } = {}) {
  const c = color
    ? {
        bold: (s) => `\x1b[1m${s}\x1b[0m`,
        green: (s) => `\x1b[32m${s}\x1b[0m`,
        yellow: (s) => `\x1b[33m${s}\x1b[0m`,
        red: (s) => `\x1b[31m${s}\x1b[0m`,
        cyan: (s) => `\x1b[36m${s}\x1b[0m`,
        dim: (s) => `\x1b[2m${s}\x1b[0m`,
      }
    : {
        bold: (s) => s,
        green: (s) => s,
        yellow: (s) => s,
        red: (s) => s,
        cyan: (s) => s,
        dim: (s) => s,
      };

  const scoreColor = report.score >= 80 ? c.green : report.score >= 50 ? c.yellow : c.red;
  const lines = [];
  lines.push(c.bold(`citedmetrics-check v${report.toolVersion || '1.1.0'} (ACRS v${report.acrsVersion || '1.0'})`));
  lines.push(`Target:  ${c.cyan(report.finalUrl)} (HTTP ${report.httpStatus}, ${report.durationMs}ms)`);
  lines.push(
    `Score:   ${scoreColor(c.bold(`${report.score}/100 (Grade ${report.grade})`))} - ${report.verdict}`,
  );
  lines.push(
    `Policy:  Live Retrieval=${report.policy.retrievalAllowed ? c.green('ALLOWED') : c.red('BLOCKED')} | Model Training=${report.policy.trainingAllowed ? c.green('ALLOWED') : c.yellow('RESTRICTED')}`,
  );
  lines.push('');
  lines.push(c.bold('ACRS v1.0 Breakdown'));

  const rows = [
    ['Robots (AI Crawlers)', report.breakdown.robots.earned, report.breakdown.robots.max],
    ['Commercial JSON-LD', report.breakdown.schema.earned, report.breakdown.schema.max],
    ['SSR Readability', report.breakdown.ssr.earned, report.breakdown.ssr.max],
    ['Metadata Hygiene', report.breakdown.meta.earned, report.breakdown.meta.max],
    ['/llms.txt Discovery', report.breakdown.llmsTxt.earned, report.breakdown.llmsTxt.max],
  ];
  for (const [label, earned, max] of rows) {
    lines.push(
      `  ${padRight(label, 22)} ${padRight(`${earned}/${max}`, 6)} ${makeBar(earned, max)}`,
    );
  }

  lines.push('');
  lines.push(c.bold('Scored AI Crawlers'));
  for (const b of report.checks.robots.bots) {
    const status = b.allowed ? c.green('ALLOW') : c.red('BLOCK');
    lines.push(
      `  ${status}  ${padRight(b.bot, 17)} ${padRight(`(${b.category})`, 18)} ${c.dim(b.matchedRule)}`,
    );
  }

  lines.push('');
  lines.push(c.bold('Technical Signals'));
  lines.push(
    `  JSON-LD:   ${report.checks.schema.hasAnyJsonLd ? report.checks.schema.types.join(', ') : 'none'}${report.checks.schema.hasCommercialSchema ? ` [commercial: ${report.checks.schema.commercialTypes.join(', ')}]` : ' [no commercial types]'}`,
  );
  lines.push(
    `  SSR HTML:  ${report.checks.ssr.wordCount} visible words (H1 count: ${report.checks.ssr.h1Count})${report.checks.ssr.likelyJsShell ? ' [likely JS shell]' : ''}`,
  );
  lines.push(
    `  /llms.txt: ${report.checks.llmsTxt.present ? `present (${report.checks.llmsTxt.lineCount} lines, ${report.checks.llmsTxt.linkCount} links)` : 'missing'}`,
  );

  if (report.fixes.length > 0) {
    lines.push('');
    lines.push(c.bold('Prioritized Engineering Fixes'));
    for (const f of report.fixes) {
      const badge =
        f.priority === 'high' ? c.red('[HIGH]') : f.priority === 'medium' ? c.yellow('[MED]') : c.dim('[LOW]');
      lines.push(`  ${badge} ${f.title}`);
      lines.push(`         ${c.dim(f.action)}`);
    }
  } else {
    lines.push('');
    lines.push(c.green('No technical AI-readiness gaps detected.'));
  }

  const scorecardUrl = buildWebScorecardUrl(report);
  const proofReportUrl = report.proofReportUrl || PROOF_REPORT_URL;
  const methodologyUrl = report.methodologyUrl || METHODOLOGY_URL;

  lines.push('');
  lines.push(`Web Scorecard: ${c.cyan(scorecardUrl)}`);
  lines.push(`Proof Report:  ${c.cyan(proofReportUrl)}`);
  lines.push(c.dim(`Methodology:   ${methodologyUrl}`));
  return `${lines.join('\n')}\n`;
}
