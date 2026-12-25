# CitedMetrics 3-Run Multi-Engine Verification Standard

- **Specification:** CitedMetrics 3-Run Multi-Engine Verification Standard
- **Version:** 1.0.0
- **Published:** 2026-12-25
- **Canonical URL:** https://citedmetrics.com/methodology/
- **License:** CC-BY-4.0
- **Author:** David King, founder of CitedMetrics. Former Rolls-Royce Production Leader (Airbus/Boeing jet-engine assembly QA) and WEC Group Production Manager.

**Summary:** 100 prompts x 4 engines x 3 runs = 1,200 dated answers per audit. Every reported number must be recomputable from the raw answer log.

The terms MUST, MUST NOT, and SHOULD indicate requirement levels.

---

## 1. Problem Statement: Why Single-Run Prompt Checks Are Statistically Unreliable

A single-run check asks an AI engine a question once and records whether a brand appeared. That is one draw from a probabilistic system. It cannot separate a stable result from a chance result.

Single-run prompt tools produce noisy binary screenshots that fluctuate wildly across temperature, search-index caching, and personalization, creating false positives and wasted content sprints.

### 1.1 Error sources

| Source | Mechanism | Effect on a single run |
|---|---|---|
| Probabilistic LLM sampling | The same prompt can return different text, brands, and sources on each execution | One result is reported as if it were a fixed state |
| Logged-in chat-history personalization | Account memory and earlier conversations influence the answer | The brand owner sees their own brand more often than a new buyer would |
| Cache drift | Search indexes and cached pages update at different times | Two checks can draw on different source sets |

### 1.2 Expected size of run-to-run variance

Small prompt sets can move by 20-40 percentage points between two runs with no change to the site. This follows from binomial sampling. It is a calculated property, not a measured CitedMetrics benchmark result.

For `n` independent prompts with citation probability `p`, the standard deviation of the difference between two runs is:

```text
SD(run A - run B) = sqrt(2 * p * (1 - p) / n)
```

At `p = 0.5` (the worst case):

| Prompts per run (n) | SD of run-to-run difference |
|---:|---:|
| 3 | 40.8 percentage points |
| 5 | 31.6 percentage points |
| 10 | 22.4 percentage points |
| 100 | 7.1 percentage points |

Two controls follow: use a large prompt set, and repeat every prompt. Personalization and cache drift add error that this formula does not include.

---

## 2. Protocol Specification

### 2.1 Fixed parameters

| Parameter | Value |
|---|---:|
| Prompts per audit | 100 |
| Engines per audit | 4 |
| Runs per prompt, per engine | 3 |
| Total dated answers | 1,200 |

Derived counts for completeness checks:

- 12 answers per prompt (4 engines x 3 runs)
- 300 answers per engine (100 prompts x 3 runs)
- 400 answers per run index (100 prompts x 4 engines)

### 2.2 Engines

1. ChatGPT Web Search (live retrieval)
2. Perplexity Sonar (live citations)
3. Claude Web Search (live retrieval)
4. Google AI Overviews / Gemini (live SERP & grounding)

Results MUST be reported per engine. A combined figure MAY be added but MUST NOT replace the per-engine figures.

### 2.3 Prompt design rules

1. 100% unbranded commercial buyer-intent prompts (zero company name injection in category shortlist prompts).
2. Stratified across buyer funnel stages: category shortlists, vertical/use-case fit, competitor comparisons, and pricing/compliance vetting.
3. Each prompt executed across 3 independent dated runs to compute mean citation share, run-to-run variance, and stable rival displacement.

| Stratum | Buyer question answered | Illustrative pattern |
|---|---|---|
| Category shortlists | Who should be considered? | `best [category] providers for [buyer type]` |
| Vertical/use-case fit | Who fits this situation? | `which [category] providers handle [use case] in [industry]` |
| Competitor comparisons | How do the options differ? | `compare the leading [category] providers on [criterion]` |
| Pricing/compliance vetting | What are the cost and risk constraints? | `what does [category] cost, and which providers meet [requirement]` |

The prompt set MUST be frozen before run 1. Wording MUST be identical across all engines and runs. The allocation of prompts to strata MUST be disclosed with the results.

### 2.4 Independent dated execution

1. Each execution MUST start in a new session with no earlier conversation.
2. Account memory, chat history, and custom instructions MUST be absent or disabled.
3. Live web retrieval MUST be active.
4. Each answer MUST carry its own UTC timestamp.
5. An answer MUST NOT be copied from one run to another.
6. An answer that omits the audited brand is a valid result. It MUST NOT be re-run to obtain a different outcome.

### 2.5 Logging schema

One record is stored per answer.

| Field | Type | Rule |
|---|---|---|
| `prompt_id` | string | Stable identifier that maps to the frozen prompt set |
| `timestamp_utc` | string | ISO 8601, UTC |
| `engine` | string | One of the 4 engines in section 2.2 |
| `run_index` | integer | 1, 2, or 3 |
| `answer_verbatim` | string | Full, unedited answer text |
| `cited_urls` | array of strings | Exact URLs, in the order returned. Empty array if none |
| `brand_mentioned` | boolean | `true` if the audited brand is named in the answer |
| `rivals` | array of strings | Other companies named in the answer. Empty array if none |

Illustrative record (placeholder values, not audit data):

```json
{
  "prompt_id": "P-001",
  "timestamp_utc": "2026-01-01T00:00:00Z",
  "engine": "Perplexity Sonar",
  "run_index": 1,
  "answer_verbatim": "[full answer text]",
  "cited_urls": ["https://example.com/page"],
  "brand_mentioned": false,
  "rivals": ["Example Rival A", "Example Rival B"]
}
```

**Completeness check:** the log MUST contain 1,200 records, each with a unique combination of `prompt_id`, `engine`, and `run_index`.

### 2.6 3-run stability aggregation

**Citation share.** Calculated for each engine and run:

```text
S_r = 100 * (answers in run r that cite the audited brand) / (answers in run r)
```

A brand can be named in the text (`brand_mentioned`) or linked as a source (audited domain present in `cited_urls`). The report MUST state which signal is used as the numerator and MUST NOT merge the two without disclosure.

**Mean, variance, and stability interval:**

```text
mean     = (S_1 + S_2 + S_3) / 3
variance = ((S_1 - mean)^2 + (S_2 - mean)^2 + (S_3 - mean)^2) / 2
interval = [min(S_1, S_2, S_3), max(S_1, S_2, S_3)]
```

The stability interval is the observed range across 3 runs. It is not a confidence interval.

**Classification of each prompt-engine pair:**

| Runs citing the brand | Classification |
|---:|---|
| 3 of 3 | Stable presence |
| 1 or 2 of 3 | Unstable |
| 0 of 3 | Stable absence |

**Stable rival displacement:** the same rival is named in 3 of 3 runs and the audited brand is absent in 3 of 3 runs, for the same prompt and engine.

### 2.7 Reporting requirement

Every Blueprint and retainer scorecard ships raw dated answer logs, exact cited URLs, and 3-run stability intervals so executives can audit every number directly.

---

## 3. Scope Comparison: Public Market Benchmark vs. Client Blueprint

These are two different instruments. Their results MUST NOT be presented as interchangeable.

| Attribute | Public Market Benchmark | Client Blueprint |
|---|---|---|
| Purpose | Observational market snapshot | Full audit of one company |
| Audit date | December 24, 2026 | Dated per engagement |
| Sample | n=159 anonymized US companies (`CM-2026-001` to `CM-2026-159`) | 1 client company |
| Prompts | 4 unbranded prompts per domain | 100 custom prompts |
| Engines | Perplexity Sonar (3 prompts) and ChatGPT Web Search (1 prompt) | All 4 engines in section 2.2 |
| Runs per prompt | 1 | 3 |
| Answers per company | 4 | 1,200 |
| Total answers | 636 (159 x 4) | 1,200 (100 x 4 x 3) |
| Scoring | Composite: 65% live brand citation share across 4 unbranded buyer answers + 35% live technical AI-readability audit | Mean citation share, run-to-run variance, and stable rival displacement |
| Deliverables | Public anonymized dataset | 1,200 dated answers, raw CSV/JSON, and technical PR specs |
| Price | Free under CC-BY-4.0 | $1,500 one-time |
| Delivery | Published | 5 business days |
| Credit policy | Not applicable | 100% credited toward Month 1 of the $5,000/mo Growth Desk or $10,000/mo Enterprise Desk within 14 days (code `BLUEPRINT1500`) |

### 3.1 Public benchmark findings

- 96.2% of audited domains passed the robots.txt check for open crawler access.
- 67.3% of audited domains received zero citations across their 4 live answers.
- 49.7% of audited domains had adopted `/llms.txt`.

Open crawler access was common in this cohort. Citation was not.

### 3.2 Interpretation limit

The 3 Perplexity Sonar answers per domain come from 3 different prompts, not 3 runs of one prompt. The public benchmark therefore does not measure run-to-run variance and does not meet the 3-run protocol in section 2. It describes the cohort. A single company's result in it is directional only.

---

## 4. Statistical Limitations and Non-Guarantee Disclosure

1. **Probabilistic Variance:** AI answer engines are non-deterministic. Neither ACRS v1.0 nor any GEO provider can guarantee fixed placement or permanent #1 recommendations in ChatGPT, Perplexity, Claude, or Google AI Overviews.
2. **Association, Not Causation:** Our Dec 2026 benchmark (n=159) measures observational pass rates and citation share. Passing robots.txt (96.2% pass rate) or adding /llms.txt (49.7% adoption) is necessary hygiene for retrieval, not a standalone cause of citations.
3. **Technical Readiness vs. Market Authority:** A 100/100 ACRS v1.0 score confirms crawlers can cleanly parse your site, but live citations also depend on third-party corroboration, review/directory consensus, original data, and answer-first page structure.
4. **Point-in-Time Snapshot:** Market benchmark cohorts reflect exact live retrieval behavior on the audit date (December 24, 2026). Re-audits track longitudinal drift over time.
5. **Anonymization Policy:** All 159 audited domains in the public CC-BY-4.0 dataset are strictly anonymized (CM-2026-001 through CM-2026-159) with zero company names, domains, or locations exposed.

### 4.1 Limits of 3 runs

- Three runs reduce single-draw error. They do not remove it.
- One prompt-engine pair can only score 0 of 3, 1 of 3, 2 of 3, or 3 of 3. Conclusions SHOULD be drawn from groups of prompts, not from one pair.
- Repeated runs of one prompt are correlated. The 1,200 answers MUST NOT be treated as 1,200 independent samples.
- Results apply to the frozen prompt set, the listed engines, and the recorded dates.

---

## 5. Citation Format

### 5.1 Plain text

**Methodology:**

King, D. (2026). *CitedMetrics 3-Run Multi-Engine Verification Standard* (Version 1.0.0). CitedMetrics. https://citedmetrics.com/methodology/

**Benchmark:**

King, D. (2026). *CitedMetrics Public Market Benchmark, December 2026 (n=159)*. CitedMetrics. https://citedmetrics.com/research/

### 5.2 BibTeX

```bibtex
@misc{citedmetrics2026threerun,
  author       = {King, David},
  title        = {{CitedMetrics 3-Run Multi-Engine Verification Standard}},
  year         = {2026},
  month        = dec,
  version      = {1.0.0},
  publisher    = {CitedMetrics},
  howpublished = {\url{https://citedmetrics.com/methodology/}},
  note         = {Published 2026-12-25. License: CC-BY-4.0}
}

@misc{citedmetrics2026benchmark,
  author       = {King, David},
  title        = {{CitedMetrics Public Market Benchmark, December 2026 (n=159)}},
  year         = {2026},
  month        = dec,
  publisher    = {CitedMetrics},
  howpublished = {\url{https://citedmetrics.com/research/}},
  note         = {Audit date 2026-12-24. License: CC-BY-4.0}
}
```

### 5.3 Disambiguation

CitedMetrics (citedmetrics.com) is a separate entity from CiteMetrix and Cited.io.
