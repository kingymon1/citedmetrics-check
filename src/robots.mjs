/**
 * src/robots.mjs
 *
 * RFC 9309 robots.txt parser and AI crawler policy evaluator.
 * Implements exact ACRS v1.0 25-point robot scoring alongside full
 * Training vs. Live Retrieval vs. User-Triggered vs. Search-Index evaluation.
 */

export const ACRS_SCORED_BOTS = [
  { name: 'OAI-SearchBot', role: 'ChatGPT live search retrieval', category: 'live_retrieval', weight: 8 },
  { name: 'PerplexityBot', role: 'Perplexity live citations', category: 'live_retrieval', weight: 8 },
  { name: 'GPTBot', role: 'OpenAI model training', category: 'model_training', weight: 3 },
  { name: 'ClaudeBot', role: 'Anthropic model training', category: 'model_training', weight: 3 },
  { name: 'Google-Extended', role: 'Gemini AI grounding and training', category: 'model_training', weight: 3 },
];

export const DEFAULT_EXTENDED_BOTS = [
  { name: 'OAI-SearchBot', operator: 'OpenAI', category: 'live_retrieval' },
  { name: 'ChatGPT-User', operator: 'OpenAI', category: 'user_triggered_fetch' },
  { name: 'GPTBot', operator: 'OpenAI', category: 'model_training' },
  { name: 'PerplexityBot', operator: 'Perplexity AI', category: 'live_retrieval' },
  { name: 'Perplexity-User', operator: 'Perplexity AI', category: 'user_triggered_fetch' },
  { name: 'Claude-SearchBot', operator: 'Anthropic', category: 'live_retrieval' },
  { name: 'Claude-User', operator: 'Anthropic', category: 'user_triggered_fetch' },
  { name: 'ClaudeBot', operator: 'Anthropic', category: 'model_training' },
  { name: 'Googlebot', operator: 'Google', category: 'search_index' },
  { name: 'Google-Extended', operator: 'Google', category: 'model_training' },
  { name: 'Applebot', operator: 'Apple', category: 'search_index' },
  { name: 'Applebot-Extended', operator: 'Apple', category: 'model_training' },
  { name: 'Bingbot', operator: 'Microsoft', category: 'search_index' },
  { name: 'CCBot', operator: 'Common Crawl', category: 'model_training' },
  { name: 'Meta-ExternalAgent', operator: 'Meta', category: 'model_training' },
  { name: 'Amazonbot', operator: 'Amazon', category: 'model_training' },
];

export const RETRIEVAL_GATE_BOTS = ['OAI-SearchBot', 'PerplexityBot', 'Claude-SearchBot'];
export const TRAINING_POLICY_BOTS = ['GPTBot', 'ClaudeBot', 'Google-Extended'];

function matchRobotsRule(pattern, targetPath = '/') {
  if (!pattern) return -1;
  const anchoredEnd = pattern.endsWith('$');
  const core = anchoredEnd ? pattern.slice(0, -1) : pattern;
  const escaped = core.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*');
  const re = new RegExp(`^${escaped}${anchoredEnd ? '$' : ''}`);
  return re.test(targetPath) ? core.length : -1;
}

export function parseRobotsGroups(robotsText) {
  const groups = [];
  let currentAgents = [];
  let currentRules = [];
  let seenRule = false;
  const sitemaps = [];

  for (const rawLine of String(robotsText || '').split(/\r?\n/)) {
    const line = rawLine.replace(/#.*$/, '').trim();
    if (!line) continue;
    const idx = line.indexOf(':');
    if (idx < 0) continue;
    const field = line.slice(0, idx).trim().toLowerCase();
    const value = line.slice(idx + 1).trim();

    if (field === 'sitemap' && value) {
      sitemaps.push(value);
      continue;
    }

    if (field === 'user-agent') {
      if (seenRule && currentAgents.length) {
        groups.push({ agents: currentAgents, rules: currentRules });
        currentAgents = [];
        currentRules = [];
        seenRule = false;
      }
      if (value) currentAgents.push(value.toLowerCase());
      continue;
    }

    if (field === 'allow' || field === 'disallow') {
      seenRule = true;
      currentRules.push({ type: field, pattern: value });
    }
  }
  if (currentAgents.length) groups.push({ agents: currentAgents, rules: currentRules });
  return { groups, sitemaps };
}

export function evaluateBotAgainstGroups(groups, botName, targetPath = '/') {
  const lower = String(botName || '').toLowerCase();
  const specificGroups = groups.filter((g) => g.agents.some((a) => a === lower));
  const matchedGroups = specificGroups.length
    ? specificGroups
    : groups.filter((g) => g.agents.includes('*'));

  if (!matchedGroups.length) {
    return {
      bot: botName,
      allowed: true,
      matchedGroup: 'none',
      matchedRule: 'No Disallow rule (allowed by default)',
    };
  }

  let bestLen = -1;
  let bestRule = null;
  for (const g of matchedGroups) {
    for (const r of g.rules) {
      if (r.type === 'disallow' && r.pattern === '') continue; // RFC 9309: empty Disallow allows all
      const len = matchRobotsRule(r.pattern, targetPath);
      if (len > bestLen || (len === bestLen && r.type === 'allow' && bestRule?.type === 'disallow')) {
        bestLen = len;
        bestRule = r;
      }
    }
  }

  const groupLabel = specificGroups.length ? botName : '*';
  if (!bestRule || bestRule.type === 'allow') {
    return {
      bot: botName,
      allowed: true,
      matchedGroup: groupLabel,
      matchedRule: bestRule ? `Allow: ${bestRule.pattern}` : 'Allowed (no matching Disallow)',
    };
  }
  return {
    bot: botName,
    allowed: false,
    matchedGroup: groupLabel,
    matchedRule: `Disallow: ${bestRule.pattern}`,
  };
}

export function parseRobotsPolicy(robotsText, targetPath = '/', { extendedBots = DEFAULT_EXTENDED_BOTS } = {}) {
  const { groups, sitemaps } = parseRobotsGroups(robotsText);

  const bots = ACRS_SCORED_BOTS.map((b) => ({
    ...evaluateBotAgainstGroups(groups, b.name, targetPath),
    role: b.role,
    category: b.category,
    weight: b.weight,
  }));

  const crawlers = extendedBots.map((c) => {
    const token = c.token || c.userAgent || c.name;
    const category = c.classification || c.category || 'unknown';
    return {
      ...evaluateBotAgainstGroups(groups, token, targetPath),
      operator: c.operator || c.company || '',
      category,
    };
  });

  const byName = new Map(crawlers.map((c) => [c.bot.toLowerCase(), c]));
  const blockedRetrievalBots = RETRIEVAL_GATE_BOTS.filter((name) => {
    const hit = byName.get(name.toLowerCase());
    return hit ? !hit.allowed : !evaluateBotAgainstGroups(groups, name, targetPath).allowed;
  });
  const blockedTrainingBots = TRAINING_POLICY_BOTS.filter((name) => {
    const hit = byName.get(name.toLowerCase());
    return hit ? !hit.allowed : !evaluateBotAgainstGroups(groups, name, targetPath).allowed;
  });

  return {
    bots,
    crawlers,
    sitemaps,
    retrievalAllowed: blockedRetrievalBots.length === 0,
    trainingAllowed: blockedTrainingBots.length === 0,
    blockedRetrievalBots,
    blockedTrainingBots,
  };
}
