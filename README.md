# citedmetrics-check

[![AI Crawler Ready](https://citedmetrics.com/api/badge.svg?domain=citedmetrics.com)](https://citedmetrics.com/check/?domain=citedmetrics.com)
[![Bing AI Citations (90d): 477,768 (52 owned sites)](https://citedmetrics.com/api/citations-badge.svg)](https://citedmetrics.com/proof-report/)

`citedmetrics-check` is a zero-dependency Node.js CLI and GitHub Action that audits a site for AI search readiness against ACRS v1.0: crawler access, JSON-LD, server-rendered HTML, page metadata, and `/llms.txt`. It is SSRF-hardened and sends zero telemetry, with a live web UI at https://citedmetrics.com/check/ and the full methodology at https://citedmetrics.com/methodology/.

**Version:** 1.0.0 | **Runtime:** Node.js >= 18 (ESM) | **License:** MIT

## Quickstart

```bash
# Human-readable report
npx citedmetrics-check citedmetrics.com

# JSON report to stdout
npx citedmetrics-check citedmetrics.com --json

# Markdown table summary to stdout
npx citedmetrics-check citedmetrics.com --markdown

# CI gate: exit 1 on a low score or a blocked retrieval bot
npx citedmetrics-check citedmetrics.com --min-score 80 --fail-on-blocked-retrieval
```

Sample output (illustrative):

```text
citedmetrics-check v1.0.0 | ACRS v1.0
Target: https://citedmetrics.com/

Score: 100/100 | Strong technical readiness

  robots.txt AI crawler access        25/25
  JSON-LD and commercial schema       25/25
  SSR HTML readability                20/20
  Page identity and metadata          20/20
  /llms.txt discovery                 10/10

Live retrieval bots:  ALLOWED
Model training bots:  ALLOWED
Commercial schema:    ProfessionalService, Service, Offer, FAQPage
```

### Usage

```text
npx citedmetrics-check <domain-or-url> [flags]
```

| Flag | Behavior |
| --- | --- |
| `--json` | Writes a machine-readable JSON report to stdout. |
| `--markdown` | Writes a Markdown table summary to stdout. |
| `--min-score <0-100>` | Exits with code 1 if the ACRS v1.0 score is below the threshold. |
| `--fail-on-blocked-retrieval` | Exits with code 1 if any live retrieval bot is blocked in `robots.txt`. |
| `--timeout <ms>` | HTTP timeout per request in milliseconds. Default: `10000`. |
| `--version` | Prints the version. |
| `--help` | Prints usage. |

## GitHub Action

```yaml
name: AI citation readiness
on: [push]
jobs:
  acrs:
    runs-on: ubuntu-latest
    steps:
      - uses: kingymon1/citedmetrics-check@v1
        id: acrs
        with:
          url: https://citedmetrics.com
          min-score: '80'
```

Each run writes a Markdown report to `$GITHUB_STEP_SUMMARY`, so the result appears on the workflow run page. Later steps can read outputs through the step ID, for example `${{ steps.acrs.outputs.score }}`.

**Inputs**

| Input | Required | Default | Description |
| --- | --- | --- | --- |
| `url` | Yes | None | Target domain or URL to audit. |
| `min-score` | No | `70` | Minimum ACRS v1.0 score (0-100) required to pass the step. |
| `fail-on-blocked-retrieval` | No | `true` | Fails the step if `OAI-SearchBot`, `ChatGPT-User`, `PerplexityBot`, `Perplexity-User`, `Claude-SearchBot`, or `Googlebot` is blocked in `robots.txt`. |
| `timeout-ms` | No | `10000` | HTTP fetch timeout per request in milliseconds. |

**Outputs**

| Output | Description |
| --- | --- |
| `score` | ACRS v1.0 readiness score (0-100). |
| `grade` | Letter grade or readiness band (A, B, C, D, F). |
| `retrieval-allowed` | Whether all live AI retrieval bots are allowed in `robots.txt` (`true` or `false`). |
| `training-allowed` | Whether AI model training bots are allowed in `robots.txt` (`true` or `false`). |
| `commercial-schema` | Whether commercial entity JSON-LD schema is detected (`true` or `false`). |
| `llms-txt` | Whether a valid `/llms.txt` file is present (`true` or `false`). |
| `report-json` | Complete single-line JSON audit report. |

## AI Crawlers: Live Retrieval vs. Model Training

Retrieval and training are separate `robots.txt` decisions. Blocking `GPTBot` opts out of OpenAI model training. Blocking `OAI-SearchBot` removes the crawler that surfaces your pages as sources in ChatGPT Search.

| Category | Token | Operator | Purpose |
| --- | --- | --- | --- |
| `live_retrieval` | `OAI-SearchBot` | OpenAI | Indexes pages for links and citations in ChatGPT Search. |
| `live_retrieval` | `PerplexityBot` | Perplexity AI | Builds the index Perplexity uses to rank and cite sources. |
| `live_retrieval` | `Claude-SearchBot` | Anthropic | Indexes pages for Claude web search and citations. |
| `user_triggered_fetch` | `ChatGPT-User` | OpenAI | Fetches a page when a ChatGPT user or Custom GPT triggers browsing. |
| `user_triggered_fetch` | `Perplexity-User` | Perplexity AI | Fetches a page when a Perplexity query needs live inspection. |
| `user_triggered_fetch` | `Claude-User` | Anthropic | Fetches a page when a Claude user's question needs live access. |
| `search_index` | `Googlebot` | Google | Builds the index behind Google Search, AI Overviews, and AI Mode. |
| `search_index` | `Bingbot` | Microsoft | Feeds Bing Search, Copilot, and external grounding pipelines. |
| `search_index` | `Applebot` | Apple | Indexes pages for Siri, Spotlight Suggestions, and Safari. |
| `model_training` | `GPTBot` | OpenAI | Collects pages to train OpenAI foundation models. |
| `model_training` | `ClaudeBot` | Anthropic | Collects pages to train Claude models. |
| `model_training` | `Google-Extended` | Google | Policy token for Gemini and Vertex AI model training. |
| `model_training` | `Applebot-Extended` | Apple | Policy token for Apple Intelligence model training. |
| `model_training` | `CCBot` | Common Crawl | Builds the open archive used in many pretraining datasets. |
| `model_training` | `Meta-ExternalAgent` | Meta | Collects pages to train Llama and improve Meta AI. |
| `model_training` | `Amazonbot` | Amazon | Collects pages for Amazon services, Alexa, and model training. |

Full records, including the official documentation URL for each crawler, are in [`data/ai-crawlers-reference.json`](data/ai-crawlers-reference.json). The file validates against [`data/ai-crawlers-reference.schema.json`](data/ai-crawlers-reference.schema.json).

## ACRS v1.0 Scoring (100 Points)

| Check | Points | Rule |
| --- | --- | --- |
| RFC 9309 `robots.txt` AI Crawler Access | 25 | `OAI-SearchBot` 8, `PerplexityBot` 8, `GPTBot` 3, `ClaudeBot` 3, `Google-Extended` 3. |
| JSON-LD Presence & Commercial Entity Schema | 25 | 10 for any valid JSON-LD, plus 15 for a commercial entity type (listed below). |
| Server-Side Rendered (SSR) HTML Readability | 20 | 200 or more words: 20. 120-199: 14. 60-119: 6. Under 60: 0. |
| Page Identity & Entity Metadata Hygiene | 20 | 4 each: title of 10 or more characters, description of 50 or more characters, canonical, complete OpenGraph triad, single `h1`. |
| Plain-Text `/llms.txt` Discovery | 10 | 3 or more lines: 10. 1-2 lines: 5. Missing or HTML soft-404: 0. |

**Commercial entity types (15):** `Product`, `SoftwareApplication`, `WebApplication`, `Service`, `Offer`, `FAQPage`, `LegalService`, `Attorney`, `MedicalBusiness`, `MedicalClinic`, `MedicalOrganization`, `MedicalProcedure`, `Dentist`, `LocalBusiness`, `ProfessionalService`.

| Score | Verdict |
| --- | --- |
| 80-100 | Strong technical readiness |
| 50-79 | Partial technical readiness |
| 0-49 | High technical leakage risk |

Blocking all three scored training tokens costs 9 points. A site that opts out of training on purpose can still score 91.

Specifications: [`spec/ACRS-v1.0.md`](spec/ACRS-v1.0.md) | [`spec/3-run-verification-standard.md`](spec/3-run-verification-standard.md)

## What This Tool Does Not Measure (The 96.2% Crawl Paradox)

This tool measures technical readiness. It does not measure whether an AI engine cites you, and a score of 100 does not predict citations.

The CitedMetrics open benchmark (Dec 24, 2026) covered `n=159` US companies and `636` live Perplexity Sonar and ChatGPT answers. In that sample, **96.2%** of companies allowed AI crawlers in `robots.txt`, yet **67.3%** earned zero brand citations.

| Segment | Zero brand citations |
| --- | --- |
| SaaS | 54.8% |
| Personal Injury Law | 70.0% |
| Dental/MedSpa DSO | 74.1% |
| Cybersecurity MSP | 96.4% |

Data: https://citedmetrics.com/research/ (CC-BY-4.0).

## Verified First-Party Portfolio Proof Report (2026-12-26)

Separately from the anonymized `n=159` benchmark above, CitedMetrics publishes a dated, SHA-256-verified first-party portfolio evidence pack from Bing Webmaster Tools AI Performance (`Microsoft Copilots and Partners`, audited `2026-12-26`) covering `74` founder-owned sites (first-party properties, not client accounts):

- **Portfolio total:** `477,768` AI citations over 90 days (`580,982` over 6 months) across `52/74` (`70.3%`) verified owned sites.
- **Commercial self-proof:** `citedmetrics.com` ranks `#18` across those owned properties with `2,821` 90-day (`3,647` 6-month) citations, including a `41.95%` citation rate on `"ai search audit pricing"`.
- **Visibility vs. direct-click caveat:** AI citations measure recommendation share inside AI answers, not direct click volume. On the top owned site (`smarttvcomparisons.com`, `302,006` 90-day / `381,206` 6-month citations), AI tools sent roughly `160` direct referral visits all year while Bing and DuckDuckGo search drove the bulk of `45,078` human visits.

Full table, cropped Bing screenshot, and downloadable JSON/CSV snapshot: https://citedmetrics.com/proof-report/

To measure citations, run live prompts repeatedly and record the sources, as described in [`spec/3-run-verification-standard.md`](spec/3-run-verification-standard.md).

CitedMetrics also sells this work as a service: a `$1,500` Blueprint and Desks at `$5,000/mo` and `$10,000/mo`, with scope at https://citedmetrics.com/pricing-and-scope/.

## Security & Privacy

- **SSRF guard:** Target hostnames are resolved and checked at the DNS and IP level before any request is sent.
- **Redirect re-validation:** Every redirect hop goes through the same checks as the original URL.
- **Zero telemetry:** No analytics, usage pings, or phone-home requests. Reports stay in your terminal or CI runner.
- **Zero runtime dependencies:** No third-party packages are installed at runtime.

See [`SECURITY.md`](SECURITY.md) for the security policy and vulnerability reporting.

## Citation & License

```bibtex
@software{king_citedmetrics_check_2026,
  author  = {King, David},
  title   = {{citedmetrics-check}},
  version = {1.0.0},
  year    = {2026},
  url     = {https://github.com/kingymon1/citedmetrics-check},
  license = {MIT}
}
```

Machine-readable citation metadata is in [`CITATION.cff`](CITATION.cff). The code is released under the [MIT License](LICENSE).

**Name disambiguation (CiteMetrix, Cited.io)**

CitedMetrics (https://citedmetrics.com) is an independent done-for-you GEO engineering desk founded by David King, not affiliated with CiteMetrix (citemetrix.com) or Cited (cited.io).
