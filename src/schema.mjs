/**
 * src/schema.mjs
 *
 * Server-rendered HTML analyzer for ACRS v1.0:
 *   - JSON-LD extraction and commercial entity schema detection (15 types)
 *   - Visible SSR word count and JS-shell detection
 *   - Identity metadata hygiene (title, description, canonical, OG triad, single H1)
 */

export const COMMERCIAL_SCHEMA_TYPES = new Set([
  'Product',
  'SoftwareApplication',
  'WebApplication',
  'Service',
  'Offer',
  'FAQPage',
  'LegalService',
  'Attorney',
  'MedicalBusiness',
  'MedicalClinic',
  'MedicalOrganization',
  'MedicalProcedure',
  'Dentist',
  'LocalBusiness',
  'ProfessionalService',
]);

const NAMED_ENTITIES = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  ndash: '-',
  mdash: '-',
  lsquo: "'",
  rsquo: "'",
  ldquo: '"',
  rdquo: '"',
  hellip: '...',
  middot: '.',
  copy: '(c)',
};

export function decodeEntities(str) {
  return String(str || '').replace(/&(?:#x([0-9a-f]+);|#(\d+);|([a-z]+);)/gi, (_all, hex, dec, name) => {
    if (name) return NAMED_ENTITIES[name.toLowerCase()] ?? ' ';
    const code = hex ? parseInt(hex, 16) : Number(dec);
    return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : ' ';
  });
}

function getAttr(tagStr, attrName) {
  const re = new RegExp(
    `(?:^|\\s)${attrName}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s"'=<>` + '`' + `]+))`,
    'i',
  );
  const m = tagStr.match(re);
  return m ? decodeEntities(m[1] ?? m[2] ?? m[3] ?? '').trim() : '';
}

export function analyzeHtml(html) {
  const raw = String(html || '');

  // 1. JSON-LD blocks
  const jsonLdBlocks = [...raw.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)].filter((m) =>
    /type\s*=\s*["']?application\/ld\+json/i.test(m[1]),
  );

  const schemaTypes = new Set();
  let parseErrors = 0;

  function collectTypes(node) {
    if (!node || typeof node !== 'object') return;
    if (Array.isArray(node)) {
      node.forEach(collectTypes);
      return;
    }
    const t = node['@type'];
    if (typeof t === 'string') {
      schemaTypes.add(t.replace(/^https?:\/\/schema\.org\//i, '').trim());
    } else if (Array.isArray(t)) {
      t.forEach((v) => {
        if (typeof v === 'string') {
          schemaTypes.add(v.replace(/^https?:\/\/schema\.org\//i, '').trim());
        }
      });
    }
    Object.values(node).forEach(collectTypes);
  }

  for (const m of jsonLdBlocks) {
    const content = m[2].trim();
    if (!content) continue;
    try {
      collectTypes(JSON.parse(content));
    } catch {
      parseErrors += 1;
    }
  }

  const types = [...schemaTypes].sort();
  const commercialTypes = types.filter((t) => COMMERCIAL_SCHEMA_TYPES.has(t));

  // 2. Meta / Title / Canonical / OG / H1
  const titleMatch = raw.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i);
  const title = titleMatch ? decodeEntities(titleMatch[1]).replace(/\s+/g, ' ').trim() : '';

  const metaTags = [...raw.matchAll(/<meta\b[^>]*>/gi)].map((m) => m[0]);
  const findMeta = (attr, value) => {
    for (const tag of metaTags) {
      if (getAttr(tag, attr).toLowerCase() === value.toLowerCase()) {
        const content = getAttr(tag, 'content');
        if (content) return content;
      }
    }
    return '';
  };

  const description = findMeta('name', 'description');
  const ogTitle = findMeta('property', 'og:title') || findMeta('name', 'og:title');
  const ogDescription = findMeta('property', 'og:description') || findMeta('name', 'og:description');
  const ogImage = findMeta('property', 'og:image') || findMeta('name', 'og:image');

  const linkTags = [...raw.matchAll(/<link\b[^>]*>/gi)].map((m) => m[0]);
  let canonical = '';
  for (const tag of linkTags) {
    const rel = getAttr(tag, 'rel').toLowerCase().split(/\s+/);
    if (rel.includes('canonical')) {
      canonical = getAttr(tag, 'href');
      if (canonical) break;
    }
  }

  const h1Matches = [...raw.matchAll(/<h1\b[^>]*>([\s\S]*?)<\/h1>/gi)]
    .map((m) => decodeEntities(m[1].replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim())
    .filter(Boolean);

  // 3. SSR visible text
  const bodyMatch = raw.match(/<body\b[^>]*>([\s\S]*)<\/body>/i);
  const bodyHtml = bodyMatch ? bodyMatch[1] : raw;
  const visibleText = decodeEntities(
    bodyHtml
      .replace(/<!--[\s\S]*?-->/g, ' ')
      .replace(/<(script|style|noscript|svg|template|iframe|object|canvas)\b[^>]*>[\s\S]*?<\/\1>/gi, ' ')
      .replace(/<[^>]+>/g, ' '),
  )
    .replace(/\s+/g, ' ')
    .trim();

  const words = visibleText ? visibleText.split(' ').filter((w) => /[a-z0-9]/i.test(w)) : [];
  const wordCount = words.length;
  const likelyJsShell = wordCount < 60 && /id=["'](?:root|app|__next|__nuxt)["']/i.test(raw);

  return {
    schema: {
      scriptBlockCount: jsonLdBlocks.length,
      parseErrors,
      types,
      hasAnyJsonLd: types.length > 0,
      hasCommercialSchema: commercialTypes.length > 0,
      commercialTypes,
    },
    ssr: {
      wordCount,
      charCount: visibleText.length,
      ssrOk: wordCount >= 120,
      likelyJsShell,
      h1Count: h1Matches.length,
      h1Text: h1Matches[0] || '',
    },
    meta: {
      title,
      titleLength: title.length,
      hasTitle: title.length >= 10,
      description,
      descriptionLength: description.length,
      hasDescription: description.length >= 50,
      canonical,
      hasCanonical: Boolean(canonical),
      ogTitle,
      ogDescription,
      ogImage,
      hasOgComplete: Boolean(ogTitle && ogDescription && ogImage),
      singleH1: h1Matches.length === 1,
    },
  };
}
