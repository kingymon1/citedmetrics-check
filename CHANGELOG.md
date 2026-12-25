# Changelog

All notable changes to `citedmetrics-check` are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [1.1.0] - 2026-12-25

Eliminates false 15-point commercial schema deductions on valid Schema.org business JSON-LD listings while preserving strict ACRS v1.0 scoring on bare stubs.

### Fixed

- Expanded `COMMERCIAL_SCHEMA_TYPES` from 15 to 100+ standard Schema.org commercial, corporate, storefront, and `LocalBusiness` subtypes (`Corporation`, `OnlineBusiness`, `OnlineStore`, `Store`, `AccountingService`, `FinancialService`, `InsuranceAgency`, `RealEstateAgent`, `HomeAndConstructionBusiness`, `GeneralContractor`, `HVACBusiness`, `Plumber`, `Restaurant`, `Hotel`, `Hospital`, `Physician`, `OfferCatalog`, `AggregateOffer`, `ProductGroup`, `MobileApplication`, `Course`, and more).
- Added rich commercial `Organization` detection (`isRichCommercialOrganizationNode`) so complete business `Organization` records with real commercial properties (`address`, `telephone`, `hasOfferCatalog`, `makesOffer`, `offers`, `priceRange`, `areaServed`, `contactPoint`, `knowsAbout`, `aggregateRating`, or full `url` + `description` + `sameAs`/`logo`/`email`) earn the full 25/25 schema score, while bare `Organization` stubs stay at 10/25.
- Added `normalizeSchemaTypeName` supporting `schema:` compact IRIs, `http://` and `https://schema.org/` full URIs, case-insensitive matching, multi-type `@type` arrays, `@graph` and nested `mainEntity`/`provider`/`publisher`/`offers` nodes, `application/ld+json; charset=utf-8` attributes, CDATA/HTML-comment/trailing-comma recovery, and Schema.org Microdata `itemtype` fallback.

## [1.0.0] - 2026-12-25

Initial public release. Implements the ACRS v1.0 specification.

### Added

#### CLI

- Zero-dependency ESM command line tool for Node.js 18 or later: `npx citedmetrics-check <domain-or-url>`.
- Output formats: `--json` and `--markdown`.
- CI gates: `--min-score <0-100>` and `--fail-on-blocked-retrieval`.
- Request control: `--timeout <ms>`.
- Utility flags: `--version` and `--help`.

#### Scoring engine

- Deterministic 0-100 scoring that matches the published methodology: <https://citedmetrics.com/methodology/>.
- Five weighted checks, 100 points total:

| Check | Points |
| --- | ---: |
| `robots.txt` access rules (RFC 9309) | 25 |
| JSON-LD and 15 Commercial Entity Schema types | 25 |
| Server-rendered (SSR) HTML readability | 20 |
| Page Metadata Hygiene | 20 |
| Plain-text `/llms.txt` | 10 |

- The score measures technical readiness only. It does not predict rankings, citations, or traffic.

#### Crawler reference data

- `data/ai-crawlers-reference.json`: canonical reference for 16 major AI and search crawlers, with an accompanying JSON Schema.
- Each entry cites verified official vendor documentation and is classified strictly as training or live retrieval.

#### GitHub Action

- Native GitHub Marketplace Action defined in `action.yml`.
- Outputs: `score`, `grade`, `retrieval-allowed`, `training-allowed`, `commercial-schema`, `llms-txt`, and `report-json`.
- Markdown report written to `$GITHUB_STEP_SUMMARY`.

#### Specifications and project files

- `spec/ACRS-v1.0.md`: complete scoring specification.
- `spec/3-run-verification-standard.md`: complete 3-run verification specification.
- `CITATION.cff`, `SECURITY.md`, `CONTRIBUTING.md`, and MIT License.

### Security

- SSRF guard applied at both the DNS and IP layers. Blocked targets:
  - IPv4 and IPv6 loopback addresses.
  - RFC 1918 private ranges.
  - Link-local ranges `169.254.0.0/16` and `fe80::/10`.
  - IPv6 unique local range `fc00::/7`.
  - Any scheme other than HTTP or HTTPS.
- Every redirect hop is re-validated against the same rules before it is followed.
- Zero telemetry and zero phone-home calls.

[1.1.0]: https://github.com/kingymon1/citedmetrics-check/releases/tag/v1.1.0
[1.0.0]: https://www.npmjs.com/package/citedmetrics-check/v/1.0.0
