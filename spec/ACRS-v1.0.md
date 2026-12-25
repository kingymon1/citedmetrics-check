# AI Citation Readiness Score (ACRS v1.0): Technical Specification

| Field | Value |
| --- | --- |
| Specification | ACRS v1.0 |
| Version | 1.0.0 |
| Published | 2026-12-25 |
| Canonical URL | https://citedmetrics.com/methodology/ |
| Reference Implementation | https://github.com/kingymon1/citedmetrics-check |
| Hosted scorer source path | `site/api/check-readiness.mjs` |
| Author | David King, founder of CitedMetrics |
| License | MIT (code) / CC-BY-4.0 (specification) |

The key words MUST, MUST NOT, SHOULD, and MAY indicate requirement levels for conforming implementations. Where this document is silent on an implementation detail, the reference implementation governs.

## 1. Scope

### 1.1 What ACRS v1.0 measures

ACRS v1.0 is a deterministic technical score from 0 to 100. It evaluates whether AI crawlers can access a site, read its server-rendered HTML, and parse its declared entities. The score is computed from HTTP responses only:

1. The initial HTML response of the audited page.
2. `/robots.txt`.
3. `/llms.txt`.

No AI engine is queried, no client-side JavaScript is executed, and no paid API is required. The cost to run the check is $0.

### 1.2 What ACRS v1.0 does not measure

ACRS v1.0 does not measure:

- Live citation share in ChatGPT, Perplexity, Claude, or Google AI Overviews.
- Rankings or recommendation position in any search or answer engine.
- Third-party corroboration, reviews, or directory consensus.
- Content accuracy, originality, or commercial quality.

A score of 100 is not a guarantee of ranking, placement, or citation. Live citation share requires a separate empirical protocol (see `CM-3RUN-1.0` in Section 1.4).

### 1.3 Evidence for the separation: the AI Crawl Paradox

The CitedMetrics benchmark dated December 24, 2026 (n=159 US B2B websites) recorded the following:

| Observation | Result |
| --- | --- |
| Sites allowing AI crawlers in `robots.txt` | 96.2% |
| Sites with zero brand citations across live ChatGPT and Perplexity buyer prompts | 67.3% |
| Sites with `/llms.txt` adopted | 49.7% |

Open crawler access was near universal in this cohort, yet most sites earned no citations. Technical access and citation share are therefore separate measurements and MUST be reported separately.

### 1.4 Defined terms

| Term code | Name | Definition |
| --- | --- | --- |
| `ACRS-1.0` | AI Citation Readiness Score (ACRS v1.0) | A deterministic 0-100 technical score evaluating RFC 9309 AI crawler access (25 pts), JSON-LD and commercial entity schema (25 pts), server-side HTML readability (20 pts), page metadata hygiene (20 pts), and plain-text /llms.txt discovery (10 pts). |
| `CM-3RUN-1.0` | CitedMetrics 3-Run Multi-Engine Verification Standard | An empirical GEO audit protocol executing 100 unbranded commercial buyer prompts across 4 live AI engines 3 independent times (1,200 dated answers) to measure stable brand citation share and rival displacement. |
| `CM-CRAWL-PARADOX` | The AI Crawl Paradox | The empirical finding from CitedMetrics' December 2026 study (n=159) that 96.2% of US B2B websites allow AI crawlers in robots.txt yet 67.3% still earn zero brand citations across live ChatGPT and Perplexity buyer prompts. |
| `CM-COMM-SCHEMA` | Commercial Entity Schema | Server-rendered Schema.org JSON-LD declaring concrete commercial offerings (Product, SoftwareApplication, Service, Offer, FAQPage, LegalService, MedicalBusiness, Dentist, LocalBusiness, ProfessionalService), distinct from generic WebPage or BreadcrumbList markup. |
| `CM-BOT-SPLIT` | Training vs. Live Retrieval AI Crawlers | The operational separation in robots.txt between model-training crawlers (GPTBot, Google-Extended, ClaudeBot, CCBot) and live search/citation bots (OAI-SearchBot, ChatGPT-User, PerplexityBot, Perplexity-User, Claude-SearchBot, Googlebot). |

The `CM-COMM-SCHEMA` definition names representative types. The complete scored list of 15 types is in Section 3.2.

## 2. Scoring Summary

### 2.1 Category weights

| # | Category | Breakdown key | Max points |
| --- | --- | --- | --- |
| 1 | RFC 9309 robots.txt AI Crawler Access | `robots` | 25 |
| 2 | JSON-LD Presence & Commercial Entity Schema | `schema` | 25 |
| 3 | Server-Side Rendered (SSR) HTML Readability | `ssr` | 20 |
| 4 | Page Identity & Entity Metadata Hygiene | `meta` | 20 |
| 5 | Plain-Text /llms.txt Discovery | `llmsTxt` | 10 |
| | **Total** | | **100** |

```text
ACRS = robots + schema + ssr + meta + llmsTxt
```

The total is a plain sum of integers. No normalization, curve, or manual adjustment is applied.

### 2.2 Verdict bands

| Score | Verdict | Meaning |
| --- | --- | --- |
| 80-100 | Strong technical readiness | Live AI retrieval crawlers can fetch, parse, and extract commercial entities cleanly; citation work should focus on answer-first proof pages and third-party corroboration. |
| 50-79 | Partial technical readiness | Crawlers can generally reach the site, but missing commercial schema, metadata gaps, or partial SSR limits reliable fact extraction. |
| 0-49 | High technical leakage risk | One or more foundational barriers (blocked search bots, JS-only rendering, or missing structured data) prevent consistent retrieval and citation. |

### 2.3 Worked example (hypothetical site)

| Category | Observed state | Points |
| --- | --- | --- |
| `robots` | All 5 scored bots allowed | 25 |
| `schema` | `WebSite` markup only, no commercial type | 10 |
| `ssr` | 150 server-rendered words | 14 |
| `meta` | 4 of 5 checks pass | 16 |
| `llmsTxt` | Missing | 0 |
| **Total** | Partial technical readiness | **65** |

## 3. Deterministic Scoring Rules

### 3.1 Category 1: RFC 9309 robots.txt AI Crawler Access (25 points)

#### Evaluation rules

`/robots.txt` is parsed per RFC 9309 with the following precedence:

1. An exact `User-agent` group overrides the wildcard `*` group.
2. Within the selected group, the longest matching path pattern wins.
3. When an `Allow` and a `Disallow` pattern match at equal length, `Allow` wins.
4. An empty `Disallow` value allows all paths.
5. An HTML soft-404 response on `/robots.txt` is ignored and treated as the allow-all default.

#### Scored bots

Each bot earns its full points when allowed and 0 when disallowed.

| User-agent | Class | Role | Points |
| --- | --- | --- | --- |
| `OAI-SearchBot` | Live retrieval | ChatGPT search retrieval | 8 |
| `PerplexityBot` | Live retrieval | Perplexity live citations | 8 |
| `GPTBot` | Model training | OpenAI crawler | 3 |
| `ClaudeBot` | Model training | Anthropic crawler | 3 |
| `Google-Extended` | Model training | Gemini AI grounding | 3 |
| **Total** | | | **25** |

#### Weighting rationale

The two live retrieval crawlers carry 8 points each (16 points total). The three training-focused bots carry 3 points each (9 points total). Each retrieval bot therefore carries 2.67x the weight of each training bot, because blocking retrieval bots immediately prevents real-time citations.

#### Precedence example

```text
User-agent: *
Disallow: /

User-agent: OAI-SearchBot
Allow: /
```

`OAI-SearchBot` matches its exact group and is allowed (8 points). The other four scored bots fall back to the wildcard group and are disallowed (0 points). Category result: 8/25.

#### 10-bot reference matrix

Live retrieval bots and model training bots are separate controls. Disallowing one class does not require disallowing the other. Bots marked 0 are classified in this specification but do not affect the score.

**Live Retrieval / Citation Bots (6)**

| User-agent | Operator | Purpose | ACRS points | Recommended B2B policy |
| --- | --- | --- | --- | --- |
| `OAI-SearchBot` | OpenAI | Indexes and surfaces web pages in ChatGPT Search answers and source footnotes. | 8 | Allow on all public commercial, pricing, research, and documentation pages. |
| `ChatGPT-User` | OpenAI | User-initiated live web browsing and real-time verification fetches inside ChatGPT. | 0 | Allow on public pages; monitored in CitedMetrics 10-bot readiness audits. |
| `PerplexityBot` | Perplexity AI | Builds Perplexity's search index and generates inline source citations. | 8 | Allow on all public commercial, comparison, and research pages. |
| `Perplexity-User` | Perplexity AI | On-demand user-triggered page fetches during live Perplexity answer generation. | 0 | Allow on public pages; monitored in CitedMetrics 10-bot readiness audits. |
| `Claude-SearchBot` | Anthropic | Indexes web content for Claude live web search retrieval and inline citations. | 0 | Allow on public commercial and documentation pages. |
| `Googlebot` | Google | Primary Google Search index crawler powering Google Organic results and Google AI Overviews. | 0 | Allow on all indexable canonical routes; required for Google AI Overviews. |

**Model Training Bots (4)**

| User-agent | Operator | Purpose | ACRS points | Recommended B2B policy |
| --- | --- | --- | --- | --- |
| `GPTBot` | OpenAI | Crawls public pages for OpenAI foundation model pre-training and post-training datasets. | 3 | Allow on public marketing/research pages if long-term parametric brand recall is desired; can be disallowed independently of OAI-SearchBot. |
| `Google-Extended` | Google | Controls whether crawled content may be used for Gemini model training and Vertex AI grounding (does not block Googlebot search ranking). | 3 | Allow on public educational and benchmark assets unless IP policy prohibits model training. |
| `ClaudeBot` | Anthropic | Anthropic's general training corpus crawler, distinct from Claude-SearchBot. | 3 | Allow on public commercial/research assets or set explicit policy per legal counsel. |
| `CCBot` | Common Crawl | Builds the open Common Crawl web archive consumed by open-weight and commercial LLM training pipelines. | 0 | Allow on public research and open-data pages for long-term entity recall across open models. |

### 3.2 Category 2: JSON-LD Presence & Commercial Entity Schema (25 points)

#### Evaluation rules

1. Parse every `<script type="application/ld+json">` block in the initial HTTP 200 HTML response.
2. Recursively extract all `@type` values, including those inside `@graph` arrays.
3. Count JSON parse errors. No point value is assigned to this count.
4. Separate generic site markup from commercial entity markup.

JSON-LD injected by client-side JavaScript is not present in the initial response and is not scored.

#### Sub-weights

| Check | Condition | Points |
| --- | --- | --- |
| `hasAnyJsonLd` | Any valid parseable JSON-LD `@type` present | 10 |
| `hasCommercialSchema` | At least one commercial entity `@type` present | 15 |
| **Total** | | **25** |

A commercial type also satisfies the first check. The possible category results are 0, 10, and 25.

#### `COMMERCIAL_SCHEMA_TYPES` (15 types)

| # | Type | # | Type | # | Type |
| --- | --- | --- | --- | --- | --- |
| 1 | `Product` | 6 | `FAQPage` | 11 | `MedicalOrganization` |
| 2 | `SoftwareApplication` | 7 | `LegalService` | 12 | `MedicalProcedure` |
| 3 | `WebApplication` | 8 | `Attorney` | 13 | `Dentist` |
| 4 | `Service` | 9 | `MedicalBusiness` | 14 | `LocalBusiness` |
| 5 | `Offer` | 10 | `MedicalClinic` | 15 | `ProfessionalService` |

#### Generic versus commercial markup

Generic `WebSite`, `WebPage`, `BreadcrumbList`, or `ImageObject` markup earns 10/25 points. It does not declare what a company sells, who it serves, or its pricing/offer structure. Commercial entity markup earns the remaining 15 points.

### 3.3 Category 3: Server-Side Rendered (SSR) HTML Readability (20 points)

#### Evaluation rules

1. Take the raw `<body>` HTML from the HTTP 200 response. Do not execute client-side JavaScript.
2. Strip HTML comments.
3. Strip the following non-content elements: `script`, `style`, `noscript`, `svg`, `template`, `iframe`, `object`, `canvas`.
4. Count the remaining alphanumeric words as `wordCount`.

#### Tiers

| Condition | Label | Points |
| --- | --- | --- |
| `wordCount >= 200` | Full SSR content | 20 |
| `wordCount >= 120 && wordCount < 200` | Passes SSR threshold (thin) | 14 |
| `wordCount >= 60 && wordCount < 120` | Partial SSR (below 120-word pass bar) | 6 |
| `wordCount < 60` | Fail / likely client-side JS shell | 0 |

| Threshold | Value |
| --- | --- |
| SSR pass threshold | 120 words |
| JS shell warning threshold | 60 words |

#### JS shell mount IDs

The following element IDs are recognized as client-side application mount points: `root`, `app`, `__next`, `__nuxt`.

Mount IDs are diagnostic. Points depend on `wordCount` only, so a server-rendered page that uses one of these IDs is scored on its content.

### 3.4 Category 4: Page Identity & Entity Metadata Hygiene (20 points)

Five document identity signals are checked in server-rendered HTML at 4 points each. These signals prevent entity ambiguity, duplicate indexing, and truncated previews during RAG extraction.

| Check | Pass condition | Points |
| --- | --- | --- |
| `hasTitle` | Descriptive `<title>` tag (>= 10 characters) | 4 |
| `hasDescription` | Meta description (>= 50 characters) | 4 |
| `hasCanonical` | Self-referencing `<link rel="canonical">` | 4 |
| `hasOgComplete` | Complete OpenGraph triad: `og:title`, `og:description`, and `og:image` | 4 |
| `singleH1` | Exactly one `<h1>` heading (`h1Count === 1`) | 4 |
| **Total** | | **20** |

Each check is binary. A page with two of the three OpenGraph properties earns 0 for `hasOgComplete`. A page with zero `<h1>` headings, or with two or more, earns 0 for `singleH1`.

### 3.5 Category 5: Plain-Text /llms.txt Discovery (10 points)

#### Evaluation rules

1. Fetch `/llms.txt` on the canonical final origin.
2. Reject HTML soft-404 fallbacks.
3. Verify non-empty plain-text Markdown structure and count non-empty lines as `lineCount`.

#### Tiers

| Condition | Label | Points |
| --- | --- | --- |
| Present, not an HTML soft-404, `lineCount >= 3` | Structured plain-text /llms.txt | 10 |
| Present, not an HTML soft-404, `lineCount >= 1 && lineCount < 3` | Minimal /llms.txt (1-2 lines) | 5 |
| Missing, or an HTML soft-404 | Missing or HTML soft-404 | 0 |

#### Weighting rationale

This category is assigned only 10% weight because the December 2026 benchmark (n=159) shows `/llms.txt` alone does not cause AI citations. Adoption in the cohort was 49.7%. The study is observational: it measures association, not causation.

## 4. Security and Network Safety Requirements

An ACRS checker fetches URLs supplied by a user and is therefore exposed to server-side request forgery (SSRF). A conforming implementation MUST meet the following requirements.

### 4.1 Scheme restriction

Only `http:` and `https:` URLs are permitted. All other schemes MUST be rejected before any network request is made.

### 4.2 Blocked address ranges

Requests to the following destinations MUST be blocked:

| Range | Description |
| --- | --- |
| `127.0.0.0/8` | IPv4 loopback |
| `::1/128` | IPv6 loopback |
| `10.0.0.0/8` | RFC 1918 private |
| `172.16.0.0/12` | RFC 1918 private |
| `192.168.0.0/16` | RFC 1918 private |
| `169.254.0.0/16` | IPv4 link-local, including cloud metadata endpoints |
| `fc00::/7` | IPv6 unique local |
| `fe80::/10` | IPv6 link-local |

The block MUST apply to IP literals in the URL and to the addresses a hostname resolves to.

### 4.3 Redirect handling

Every redirect hop MUST be re-validated against Sections 4.1 and 4.2 before it is followed. Validating only the initial URL is non-conforming.

### 4.4 Telemetry

The checker MUST NOT send telemetry or phone home. Audited URLs, scores, and environment details MUST NOT be transmitted to CitedMetrics or any third party. Outbound HTTP requests are limited to the audited site and its validated redirect targets.

## 5. Limitations

1. **Probabilistic Variance:** AI answer engines are non-deterministic. Neither ACRS v1.0 nor any GEO provider can guarantee fixed placement or permanent #1 recommendations in ChatGPT, Perplexity, Claude, or Google AI Overviews.
2. **Association, Not Causation:** Our Dec 2026 benchmark (n=159) measures observational pass rates and citation share. Passing robots.txt (96.2% pass rate) or adding /llms.txt (49.7% adoption) is necessary hygiene for retrieval, not a standalone cause of citations.
3. **Technical Readiness vs. Market Authority:** A 100/100 ACRS v1.0 score confirms crawlers can cleanly parse your site, but live citations also depend on third-party corroboration, review/directory consensus, original data, and answer-first page structure.
4. **Point-in-Time Snapshot:** Market benchmark cohorts reflect exact live retrieval behavior on the audit date (December 24, 2026). Re-audits track longitudinal drift over time.
5. **Anonymization Policy:** All 159 audited domains in the public CC-BY-4.0 dataset are strictly anonymized (CM-2026-001 through CM-2026-159) with zero company names, domains, or locations exposed.

## 6. Versioning Policy and Attribution

### 6.1 Versioning policy

ACRS uses `MAJOR.MINOR.PATCH` version numbers.

| Change | Version increment |
| --- | --- |
| Category added or removed, or category maximum changed | MAJOR |
| Sub-weight, threshold, tier, scored bot, or commercial schema type changed | MINOR |
| Wording correction with no effect on any score | PATCH |

- Published reports MUST state the ACRS version and the audit date.
- Scores produced under different MAJOR or MINOR versions MUST NOT be compared as like for like.
- If this file and the canonical URL differ on a number, rule, weight, or type, the canonical URL takes precedence and the difference SHOULD be reported as a defect in the repository.

### 6.2 License and citation

The reference implementation is licensed under MIT. This specification is licensed under CC-BY-4.0. Reuse of the specification requires attribution. Suggested citation:

```text
King, D. (2026). AI Citation Readiness Score (ACRS v1.0), Version 1.0.0.
CitedMetrics. https://citedmetrics.com/methodology/
```

### 6.3 Author

David King is the founder of CitedMetrics, a former Rolls-Royce Production Leader (Airbus and Boeing jet-engine assembly QA), and a former WEC Group Production Manager.

### 6.4 Disambiguation

CitedMetrics (citedmetrics.com) is an independent done-for-you GEO engineering desk founded by David King. It is not CiteMetrix (citemetrix.com) and it is not Cited (cited.io).
