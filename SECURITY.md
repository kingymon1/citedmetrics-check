# Security Policy

## Scope and Threat Model

`citedmetrics-check` fetches user-supplied public URLs over HTTP(S) to inspect `robots.txt`, `/llms.txt`, and server-rendered HTML. Because it is designed to run safely inside developer terminals and GitHub Actions CI pipelines, the tool enforces strict outbound network protections by default:

- **Zero Telemetry:** `citedmetrics-check` never phones home, never collects analytics, and never transmits inspected URLs or results to CitedMetrics or any third party.
- **Zero External Dependencies:** Pure Node.js standard library modules only (`node:dns/promises`, `node:net`, `node:fs`, `node:path`, `node:url`), eliminating transitive supply-chain risk.
- **SSRF Hardening (`src/ssrf.mjs`):**
  - Only `http://` and `https://` URLs without embedded credentials or custom ports are permitted.
  - Direct IP literals (IPv4, IPv6, bracketed IPv6, decimal/hex/octal integer forms) and local/internal hostnames (`localhost`, `*.local`, `*.internal`, `*.home.arpa`, `metadata.google.internal`) are blocked before any DNS lookup.
  - Every hostname is resolved via `dns.lookup(host, { all: true })` and every returned address is checked against non-public IPv4 and IPv6 ranges (loopback, RFC 1918, CGNAT `100.64.0.0/10`, link-local `169.254.0.0/16`, multicast/reserved, `::`, `::1`, `::ffff:0:0/96`, `64:ff9b::/96`, `2002::/16`, `fc00::/7`, `fe80::/10`, `fec0::/10`, `ff00::/8`, `2001:db8::/32`).
  - Redirects (`301`/`302`/`303`/`307`/`308`) are handled manually (`redirect: "manual"`, max 3 hops), and every redirect target is re-validated through the full URL + DNS + IP guard before opening a connection.
  - Response bodies are streamed with a strict 2 MB ceiling and configurable request timeout.

## Supported Versions

| Version | Supported |
| --- | --- |
| `1.x` | Yes |

## Reporting a Vulnerability

If you discover an SSRF bypass, parser denial-of-service vector, or security issue in `citedmetrics-check`, please report it privately to `support@citedmetrics.com` with:

1. Reproduction steps or a minimal test case.
2. Affected version and Node.js runtime version.
3. Expected vs. actual behavior.

We acknowledge security reports within 2 business days and publish fixes with credit (unless anonymity is requested).
