# Contributing to citedmetrics-check

Contributions that improve AI crawler accuracy, RFC 9309 compliance, Schema.org detection, or SSRF hardening are welcome.

## Engineering Standards

1. **Zero runtime dependencies:** Do not add packages to `dependencies` in `package.json`. Use Node.js >= 18 built-in modules only.
2. **Preserve ACRS v1.0 parity:** Any change affecting scoring weights must remain synchronized with `spec/ACRS-v1.0.md` and the published specification at `https://citedmetrics.com/methodology/`.
3. **Verifiable crawler documentation:** Pull requests adding or updating entries in `data/ai-crawlers-reference.json` must include official HTTP 200 vendor documentation URLs and pass `data/ai-crawlers-reference.schema.json` validation.
4. **No SSRF regressions:** All network changes must pass `test/ssrf.test.mjs`.

## Local Development

```bash
git clone https://github.com/kingymon1/citedmetrics-check.git
cd citedmetrics-check
npm test
```

## Running the CLI Locally

```bash
node ./bin/citedmetrics-check.mjs citedmetrics.com
node ./bin/citedmetrics-check.mjs citedmetrics.com --json
node ./bin/citedmetrics-check.mjs citedmetrics.com --markdown
```
