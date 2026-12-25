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
  'ProductGroup',
  'IndividualProduct',
  'ProductModel',
  'SoftwareApplication',
  'WebApplication',
  'MobileApplication',
  'VideoGame',
  'Service',
  'GovernmentService',
  'FinancialProduct',
  'LoanOrCredit',
  'BankAccount',
  'InvestmentOrDeposit',
  'PaymentCard',
  'Course',
  'Offer',
  'AggregateOffer',
  'OfferCatalog',
  'FAQPage',
  'Corporation',
  'OnlineBusiness',
  'OnlineStore',
  'LocalBusiness',
  'ProfessionalService',
  'LegalService',
  'Attorney',
  'Notary',
  'AccountingService',
  'FinancialService',
  'InsuranceAgency',
  'BankOrCreditUnion',
  'RealEstateAgent',
  'MedicalBusiness',
  'MedicalClinic',
  'MedicalOrganization',
  'MedicalProcedure',
  'Dentist',
  'Hospital',
  'Physician',
  'Optician',
  'Pharmacy',
  'VeterinaryCare',
  'DiagnosticLab',
  'HomeAndConstructionBusiness',
  'GeneralContractor',
  'Electrician',
  'HVACBusiness',
  'HousePainter',
  'Locksmith',
  'MovingCompany',
  'Plumber',
  'RoofingContractor',
  'AutomotiveBusiness',
  'AutoBodyShop',
  'AutoDealer',
  'AutoPartsStore',
  'AutoRental',
  'AutoRepair',
  'AutoWash',
  'GasStation',
  'MotorcycleDealer',
  'MotorcycleRepair',
  'HealthAndBeautyBusiness',
  'BeautySalon',
  'DaySpa',
  'HairSalon',
  'HealthClub',
  'NailSalon',
  'FoodEstablishment',
  'Bakery',
  'BarOrPub',
  'Brewery',
  'CafeOrCoffeeShop',
  'Distillery',
  'FastFoodRestaurant',
  'IceCreamShop',
  'Restaurant',
  'Winery',
  'LodgingBusiness',
  'BedAndBreakfast',
  'Campground',
  'Hostel',
  'Hotel',
  'Motel',
  'Resort',
  'VacationRental',
  'Store',
  'BikeStore',
  'BookStore',
  'ClothingStore',
  'ComputerStore',
  'ConvenienceStore',
  'DepartmentStore',
  'ElectronicsStore',
  'Florist',
  'FurnitureStore',
  'GardenStore',
  'GroceryStore',
  'HardwareStore',
  'HobbyShop',
  'HomeGoodsStore',
  'JewelryStore',
  'LiquorStore',
  'MensClothingStore',
  'MobilePhoneStore',
  'MusicStore',
  'OfficeEquipmentStore',
  'OutletStore',
  'PetStore',
  'ShoeStore',
  'SportingGoodsStore',
  'TireShop',
  'ToyStore',
  'WholesaleStore',
  'ChildCare',
  'DryCleaningOrLaundry',
  'EmergencyService',
  'EmploymentAgency',
  'EntertainmentBusiness',
  'InternetCafe',
  'RecyclingCenter',
  'SelfStorage',
  'ShoppingCenter',
  'SportsActivityLocation',
  'TravelAgency',
  'EducationalOrganization',
  'CollegeOrUniversity',
  'School',
  'Vehicle',
  'Car',
]);

const COMMERCIAL_SCHEMA_LOOKUP = new Map(
  [...COMMERCIAL_SCHEMA_TYPES].map((t) => [t.toLowerCase(), t]),
);

const RICH_ORG_COMMERCIAL_KEYS = [
  'hasOfferCatalog',
  'makesOffer',
  'offers',
  'priceRange',
  'areaServed',
  'serviceArea',
  'openingHours',
  'openingHoursSpecification',
  'aggregateRating',
  'review',
  'address',
  'telephone',
  'contactPoint',
  'knowsAbout',
  'department',
  'naics',
  'isicV4',
  'duns',
  'taxID',
  'vatID',
];

function normalizeSchemaTypeName(raw) {
  const cleaned = String(raw || '')
    .trim()
    .replace(/^(?:https?:)?\/\/(?:www\.)?schema\.org\//i, '')
    .replace(/^schema:/i, '')
    .trim();
  if (!cleaned) return '';
  return COMMERCIAL_SCHEMA_LOOKUP.get(cleaned.toLowerCase()) || cleaned;
}

function isRichCommercialOrganizationNode(node, normalizedTypes) {
  if (!normalizedTypes.some((t) => t.toLowerCase() === 'organization')) return false;
  for (const key of RICH_ORG_COMMERCIAL_KEYS) {
    const v = node[key];
    if (v !== undefined && v !== null && v !== '' && (!Array.isArray(v) || v.length > 0)) {
      return true;
    }
  }
  if (node.url && node.description && (node.sameAs || node.logo || node.email)) {
    return true;
  }
  return false;
}

function parseJsonLdSafely(rawContent) {
  let content = String(rawContent || '')
    .replace(/^\uFEFF/, '')
    .trim()
    .replace(/^<!--\s*/, '')
    .replace(/\s*-->$/, '')
    .replace(/^\/\/\s*<!\[CDATA\[\s*/i, '')
    .replace(/^<!\[CDATA\[\s*/i, '')
    .replace(/\s*(?:\/\/\s*)?\]\]>$/i, '')
    .trim();
  if (!content) return null;
  try {
    return JSON.parse(content);
  } catch {
    return JSON.parse(content.replace(/,\s*([}\]])/g, '$1'));
  }
}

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

  // 1. JSON-LD blocks (plus Schema.org Microdata itemtype fallback)
  const jsonLdBlocks = [...raw.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)].filter((m) =>
    /type\s*=\s*["']?application\/ld\+json(?:\s*;[^"'>]*)?["']?/i.test(m[1]),
  );

  const schemaTypes = new Set();
  const commercialTypeSet = new Set();
  let parseErrors = 0;

  function collectTypes(node) {
    if (!node || typeof node !== 'object') return;
    if (Array.isArray(node)) {
      node.forEach(collectTypes);
      return;
    }
    const rawTypes = [];
    const t = node['@type'];
    if (typeof t === 'string') rawTypes.push(t);
    else if (Array.isArray(t)) {
      for (const v of t) {
        if (typeof v === 'string') rawTypes.push(v);
      }
    }
    const normalized = rawTypes.map(normalizeSchemaTypeName).filter(Boolean);
    for (const nt of normalized) {
      schemaTypes.add(nt);
      if (COMMERCIAL_SCHEMA_LOOKUP.has(nt.toLowerCase())) {
        commercialTypeSet.add(COMMERCIAL_SCHEMA_LOOKUP.get(nt.toLowerCase()));
      }
    }
    if (isRichCommercialOrganizationNode(node, normalized)) {
      commercialTypeSet.add('Organization');
    }
    Object.values(node).forEach(collectTypes);
  }

  for (const m of jsonLdBlocks) {
    const content = m[2].trim();
    if (!content) continue;
    try {
      const parsed = parseJsonLdSafely(content);
      if (parsed) collectTypes(parsed);
    } catch {
      parseErrors += 1;
    }
  }

  for (const m of raw.matchAll(/\bitemtype\s*=\s*["']([^"']+)["']/gi)) {
    for (const token of m[1].trim().split(/\s+/)) {
      if (!/^(?:https?:)?\/\/(?:www\.)?schema\.org\//i.test(token)) continue;
      const nt = normalizeSchemaTypeName(token);
      if (!nt) continue;
      schemaTypes.add(nt);
      if (COMMERCIAL_SCHEMA_LOOKUP.has(nt.toLowerCase())) {
        commercialTypeSet.add(COMMERCIAL_SCHEMA_LOOKUP.get(nt.toLowerCase()));
      }
    }
  }

  const types = [...schemaTypes].sort();
  const commercialTypes = [...commercialTypeSet].sort();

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
