/**
 * src/audit.mjs
 *
 * Core ACRS v1.0 audit engine for citedmetrics-check.
 * Zero external dependencies. Zero telemetry. Pure Node >= 18 ESM.
 */

import dns from 'node:dns/promises';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  cleanInput,
  validateTargetUrl,
  safeFetch,
  DEFAULT_TIMEOUT_MS,
  DEFAULT_MAX_BODY_BYTES,
  DEFAULT_MAX_REDIRECTS,
} from './ssrf.mjs';
import { parseRobotsPolicy, DEFAULT_EXTENDED_BOTS } from './robots.mjs';
import { analyzeHtml } from './schema.mjs';
import { computeGrade } from './formatters.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export const TOOL_VERSION = '1.1.0';
export const ACRS_VERSION = '1.0';

let cachedReferenceBots = null;

export function loadCrawlersReference() {
  if (cachedReferenceBots) return cachedReferenceBots;
  const refPath = path.resolve(__dirname, '../data/ai-crawlers-reference.json');
  try {
    if (fs.existsSync(refPath)) {
      const data = JSON.parse(fs.readFileSync(refPath, 'utf8'));
      if (Array.isArray(data?.crawlers) && data.crawlers.length > 0) {
        cachedReferenceBots = data.crawlers;
        return cachedReferenceBots;
      }
    }
  } catch {
    // fallback to built-in default 16-bot matrix
  }
  return DEFAULT_EXTENDED_BOTS;
}

export async function auditDomain(
  rawInput,
  {
    fetchImpl = globalThis.fetch,
    lookup = dns.lookup,
    timeoutMs = DEFAULT_TIMEOUT_MS,
    maxBodyBytes = DEFAULT_MAX_BODY_BYTES,
    maxRedirects = DEFAULT_MAX_REDIRECTS,
    crawlersReference,
  } = {},
) {
  const { url: targetUrl } = await validateTargetUrl(rawInput, { lookup });
  const startedAt = Date.now();

  const fetchOpts = { fetchImpl, lookup, timeoutMs, maxBodyBytes, maxRedirects };

  // Fetch target page first so redirects settle on the canonical origin.
  const pageRes = await safeFetch(targetUrl, { ...fetchOpts, optional: false });
  const finalUrl = new URL(pageRes.url);
  const origin = finalUrl.origin;

  // Fetch /robots.txt and /llms.txt in parallel against canonical final origin.
  const [robotsRes, llmsRes] = await Promise.all([
    safeFetch(new URL('/robots.txt', origin), { ...fetchOpts, optional: true }),
    safeFetch(new URL('/llms.txt', origin), { ...fetchOpts, optional: true }),
  ]);

  // 1. Robots.txt evaluation (25 pts)
  const robotsIsHtml =
    robotsRes.ok &&
    /text\/html/i.test(robotsRes.contentType) &&
    /<!doctype|<html/i.test(robotsRes.body.slice(0, 300));
  const robotsPresent = robotsRes.ok && !robotsIsHtml;
  const extendedBots = Array.isArray(crawlersReference) ? crawlersReference : loadCrawlersReference();
  const robotsParsed = parseRobotsPolicy(robotsPresent ? robotsRes.body : '', finalUrl.pathname || '/', {
    extendedBots,
  });
  const robotsPoints = robotsParsed.bots.reduce((sum, b) => sum + (b.allowed ? b.weight : 0), 0);
  const blockedBots = robotsParsed.bots.filter((b) => !b.allowed).map((b) => b.bot);

  // 2. /llms.txt evaluation (10 pts)
  const llmsIsHtml =
    llmsRes.ok &&
    (/text\/html/i.test(llmsRes.contentType) || /^\s*(?:<!doctype|<html)/i.test(llmsRes.body.slice(0, 300)));
  const llmsLines =
    llmsRes.ok && !llmsIsHtml
      ? llmsRes.body
          .split(/\r?\n/)
          .map((l) => l.trim())
          .filter(Boolean)
      : [];
  const llmsPresent = llmsRes.ok && !llmsIsHtml && llmsLines.length > 0;
  const llmsLinkCount = llmsPresent ? (llmsRes.body.match(/https?:\/\/[^\s)]+/g) || []).length : 0;
  const llmsPoints = llmsPresent ? (llmsLines.length >= 3 ? 10 : 5) : 0;

  // 3, 4, 5. HTML analysis (Schema 25 pts, SSR 20 pts, Meta 20 pts)
  const htmlAnalysis = analyzeHtml(pageRes.body);
  const schemaPoints =
    (htmlAnalysis.schema.hasAnyJsonLd ? 10 : 0) + (htmlAnalysis.schema.hasCommercialSchema ? 15 : 0);
  const ssrPoints =
    htmlAnalysis.ssr.wordCount >= 200
      ? 20
      : htmlAnalysis.ssr.wordCount >= 120
        ? 14
        : htmlAnalysis.ssr.wordCount >= 60
          ? 6
          : 0;
  const metaPoints =
    (htmlAnalysis.meta.hasTitle ? 4 : 0) +
    (htmlAnalysis.meta.hasDescription ? 4 : 0) +
    (htmlAnalysis.meta.hasCanonical ? 4 : 0) +
    (htmlAnalysis.meta.hasOgComplete ? 4 : 0) +
    (htmlAnalysis.meta.singleH1 ? 4 : 0);

  const score = robotsPoints + llmsPoints + schemaPoints + ssrPoints + metaPoints;
  const grade = computeGrade(score);
  const verdict =
    score >= 80
      ? 'Strong technical readiness'
      : score >= 50
        ? 'Partial technical readiness'
        : 'High technical leakage risk';

  // 6. Prioritized engineering fix list
  const fixes = [];
  if (blockedBots.length > 0 || !robotsParsed.retrievalAllowed) {
    const blockedList = [...new Set([...robotsParsed.blockedRetrievalBots, ...blockedBots])];
    fixes.push({
      priority: 'high',
      check: 'robots',
      title: `Unblock AI search crawlers in robots.txt (${blockedList.join(', ')})`,
      impact: `Losing ${25 - robotsPoints} of 25 ACRS crawl-access points. Blocked live-retrieval crawlers cannot cite commercial pages.`,
      action:
        'Allow OAI-SearchBot, PerplexityBot, and Claude-SearchBot on public commercial pages while setting separate policy for training bots.',
      codeHint:
        'User-agent: OAI-SearchBot\nAllow: /\n\nUser-agent: PerplexityBot\nAllow: /\n\nUser-agent: Claude-SearchBot\nAllow: /',
    });
  }
  if (!htmlAnalysis.ssr.ssrOk) {
    fixes.push({
      priority: 'high',
      check: 'ssr',
      title: htmlAnalysis.ssr.likelyJsShell
        ? `Page ships a JavaScript shell (${htmlAnalysis.ssr.wordCount} visible SSR words)`
        : `Thin server-rendered HTML (${htmlAnalysis.ssr.wordCount} visible words)`,
      impact: `Scoring ${ssrPoints}/20 on SSR readability. AI retrieval bots do not reliably execute client-side JavaScript.`,
      action:
        'Server-render primary positioning copy, pricing/service facts, and FAQs in the initial HTTP 200 HTML response.',
      codeHint: `curl -sL https://${finalUrl.hostname} | wc -w`,
    });
  }
  if (!htmlAnalysis.schema.hasCommercialSchema) {
    fixes.push({
      priority: 'high',
      check: 'schema',
      title: htmlAnalysis.schema.hasAnyJsonLd
        ? `Add commercial JSON-LD schema (only generic types found: ${htmlAnalysis.schema.types.slice(0, 4).join(', ')})`
        : 'Add valid JSON-LD structured data with commercial types',
      impact: `Scoring ${schemaPoints}/25 on structured data. In the Dec 2026 US B2B benchmark (n=159), only 40.3% shipped commercial schema.`,
      action:
        'Publish server-rendered Product, SoftwareApplication, Service, Offer, LegalService, MedicalBusiness, or FAQPage JSON-LD.',
      codeHint:
        '{"@context":"https://schema.org","@type":"Service","name":"...","provider":{"@type":"Organization","name":"..."}}',
    });
  }
  if (
    !htmlAnalysis.meta.hasTitle ||
    !htmlAnalysis.meta.hasCanonical ||
    !htmlAnalysis.meta.singleH1 ||
    !htmlAnalysis.meta.hasDescription ||
    !htmlAnalysis.meta.hasOgComplete
  ) {
    const missingBits = [];
    if (!htmlAnalysis.meta.hasTitle) missingBits.push('<title> (>=10 chars)');
    if (!htmlAnalysis.meta.hasDescription) missingBits.push('meta description (>=50 chars)');
    if (!htmlAnalysis.meta.hasCanonical) missingBits.push('rel="canonical"');
    if (!htmlAnalysis.meta.singleH1) missingBits.push(`single <h1> (found ${htmlAnalysis.ssr.h1Count})`);
    if (!htmlAnalysis.meta.hasOgComplete) {
      missingBits.push('complete OpenGraph triad (og:title, og:description, og:image)');
    }
    fixes.push({
      priority: 'medium',
      check: 'meta',
      title: `Complete page identity metadata (${missingBits.join(', ')})`,
      impact: `Scoring ${metaPoints}/20 on metadata hygiene.`,
      action:
        'Emit one self-referencing HTTPS canonical, one descriptive H1, meta description, and complete OpenGraph tags.',
      codeHint: `<link rel="canonical" href="${finalUrl.toString()}" />`,
    });
  }
  if (!llmsPresent) {
    fixes.push({
      priority: 'low',
      check: 'llms_txt',
      title: 'Publish a plain-text /llms.txt index at the root domain',
      impact: 'Scoring 0/10 on /llms.txt discovery.',
      action:
        'Add a Markdown /llms.txt summarizing core offerings, pricing, methodology, and canonical documentation links.',
      codeHint: `# ${finalUrl.hostname}\n> Concise summary of what your organization builds and who it serves.\n\n## Core Pages\n- [Overview](${origin}/)`,
    });
  }

  return {
    ok: true,
    tool: 'citedmetrics-check',
    toolVersion: TOOL_VERSION,
    acrsVersion: ACRS_VERSION,
    checkedAt: new Date().toISOString(),
    durationMs: Date.now() - startedAt,
    inputUrl: cleanInput(rawInput, 512),
    url: finalUrl.toString(),
    finalUrl: finalUrl.toString(),
    domain: finalUrl.hostname,
    httpStatus: pageRes.status,
    score,
    maxScore: 100,
    grade,
    verdict,
    retrievalAllowed: robotsParsed.retrievalAllowed,
    trainingAllowed: robotsParsed.trainingAllowed,
    commercialSchema: htmlAnalysis.schema.hasCommercialSchema,
    hasLlmsTxt: llmsPresent,
    policy: {
      retrievalAllowed: robotsParsed.retrievalAllowed,
      trainingAllowed: robotsParsed.trainingAllowed,
      blockedRetrievalBots: robotsParsed.blockedRetrievalBots,
      blockedTrainingBots: robotsParsed.blockedTrainingBots,
    },
    scores: {
      robots: robotsPoints,
      schema: schemaPoints,
      ssr: ssrPoints,
      meta: metaPoints,
      llmsTxt: llmsPoints,
    },
    breakdown: {
      robots: { earned: robotsPoints, max: 25 },
      schema: { earned: schemaPoints, max: 25 },
      ssr: { earned: ssrPoints, max: 20 },
      meta: { earned: metaPoints, max: 20 },
      llmsTxt: { earned: llmsPoints, max: 10 },
    },
    robots: {
      present: robotsPresent,
      httpStatus: robotsRes.status,
      url: new URL('/robots.txt', origin).toString(),
      score: robotsPoints,
      retrievalAllowed: robotsParsed.retrievalAllowed,
      trainingAllowed: robotsParsed.trainingAllowed,
      blockedCount: blockedBots.length,
      blockedBots,
      sitemaps: robotsParsed.sitemaps.slice(0, 5),
      bots: robotsParsed.bots,
      crawlers: robotsParsed.crawlers,
    },
    llmsTxt: {
      present: llmsPresent,
      httpStatus: llmsRes.status,
      url: new URL('/llms.txt', origin).toString(),
      score: llmsPoints,
      lineCount: llmsLines.length,
      linkCount: llmsLinkCount,
      byteLength: llmsPresent ? llmsRes.bytes : 0,
      isSoft404Html: llmsIsHtml,
    },
    schema: {
      ...htmlAnalysis.schema,
      score: schemaPoints,
    },
    ssr: {
      ...htmlAnalysis.ssr,
      score: ssrPoints,
      bodyTruncated: pageRes.truncated,
    },
    meta: {
      ...htmlAnalysis.meta,
      score: metaPoints,
    },
    checks: {
      robots: {
        present: robotsPresent,
        httpStatus: robotsRes.status,
        url: new URL('/robots.txt', origin).toString(),
        blockedCount: blockedBots.length,
        blockedBots,
        sitemaps: robotsParsed.sitemaps.slice(0, 5),
        bots: robotsParsed.bots,
        crawlers: robotsParsed.crawlers,
      },
      llmsTxt: {
        present: llmsPresent,
        httpStatus: llmsRes.status,
        url: new URL('/llms.txt', origin).toString(),
        lineCount: llmsLines.length,
        linkCount: llmsLinkCount,
        byteLength: llmsPresent ? llmsRes.bytes : 0,
        isSoft404Html: llmsIsHtml,
      },
      schema: htmlAnalysis.schema,
      ssr: {
        ...htmlAnalysis.ssr,
        bodyTruncated: pageRes.truncated,
      },
      meta: htmlAnalysis.meta,
    },
    fixes,
    scorecardUrl: `https://citedmetrics.com/check/?domain=${encodeURIComponent(finalUrl.hostname.toLowerCase())}`,
    proofReportUrl: 'https://citedmetrics.com/proof-report/',
    methodologyUrl: 'https://citedmetrics.com/methodology/',
  };
}

export const analyzeDomain = auditDomain;
