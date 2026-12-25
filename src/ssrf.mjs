/**
 * src/ssrf.mjs
 *
 * Strict SSRF protection for outbound HTTP(S) inspection.
 * Zero external dependencies. Re-validates every redirect hop against
 * scheme, authority, hostname, and resolved DNS IP ranges.
 */

import dns from 'node:dns/promises';
import net from 'node:net';

export const DEFAULT_TIMEOUT_MS = 10_000;
export const DEFAULT_MAX_BODY_BYTES = 2 * 1024 * 1024; // 2 MB strict ceiling
export const DEFAULT_MAX_REDIRECTS = 3;
export const USER_AGENT =
  'citedmetrics-check/1.1.0 (+https://github.com/kingymon1/citedmetrics-check)';

export function makeAuditError(code, message, status = 400) {
  return Object.assign(new Error(message), { code, status });
}

export function cleanInput(value, max = 512) {
  return String(value ?? '')
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .trim()
    .slice(0, max);
}

function parseIpv4Parts(ip) {
  const parts = String(ip || '').split('.');
  if (parts.length !== 4) return null;
  const nums = parts.map((p) => (/^\d{1,3}$/.test(p) ? Number(p) : -1));
  if (nums.some((n) => n < 0 || n > 255)) return null;
  return nums;
}

export function isBlockedIpv4(ip) {
  const p = parseIpv4Parts(ip);
  if (!p) return true;
  const [a, b, c] = p;
  if (a === 0) return true; // 0.0.0.0/8 ("this network")
  if (a === 10) return true; // 10.0.0.0/8 (RFC 1918)
  if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10 (CGNAT)
  if (a === 127) return true; // 127.0.0.0/8 (loopback)
  if (a === 169 && b === 254) return true; // 169.254.0.0/16 (link-local & cloud metadata)
  if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12 (RFC 1918)
  if (a === 192 && b === 0 && (c === 0 || c === 2)) return true; // 192.0.0.0/24, 192.0.2.0/24
  if (a === 192 && b === 88 && c === 99) return true; // 192.88.99.0/24
  if (a === 192 && b === 168) return true; // 192.168.0.0/16 (RFC 1918)
  if (a === 198 && (b === 18 || b === 19)) return true; // 198.18.0.0/15 (benchmark)
  if (a === 198 && b === 51 && c === 100) return true; // 198.51.100.0/24 (TEST-NET-2)
  if (a === 203 && b === 0 && c === 113) return true; // 203.0.113.0/24 (TEST-NET-3)
  if (a >= 224) return true; // multicast (224.0.0.0/4), reserved (240.0.0.0/4), broadcast
  return false;
}

function expandIpv6ToWords(address) {
  let raw = String(address || '').toLowerCase().split('%')[0];
  const lastColon = raw.lastIndexOf(':');
  if (lastColon >= 0 && raw.slice(lastColon + 1).includes('.')) {
    const v4 = parseIpv4Parts(raw.slice(lastColon + 1));
    if (!v4) return null;
    const hi = ((v4[0] << 8) | v4[1]).toString(16);
    const lo = ((v4[2] << 8) | v4[3]).toString(16);
    raw = `${raw.slice(0, lastColon)}:${hi}:${lo}`;
  }
  const halves = raw.split('::');
  if (halves.length > 2) return null;
  const left = halves[0] ? halves[0].split(':') : [];
  const right = halves.length === 2 && halves[1] ? halves[1].split(':') : [];
  const missing = 8 - (left.length + right.length);
  if (halves.length === 1 && missing !== 0) return null;
  if (halves.length === 2 && missing < 1) return null;
  const full = [...left, ...Array(Math.max(0, missing)).fill('0'), ...right];
  if (full.length !== 8) return null;
  const words = full.map((h) => (/^[0-9a-f]{1,4}$/.test(h) ? parseInt(h, 16) : -1));
  if (words.some((w) => w < 0)) return null;
  return words;
}

export function isBlockedIp(address) {
  const cleaned = String(address || '').trim().replace(/^\[|\]$/g, '').split('%')[0];
  const family = net.isIP(cleaned);
  if (family === 4) return isBlockedIpv4(cleaned);
  if (family === 6) {
    const w = expandIpv6ToWords(cleaned);
    if (!w) return true;
    // Unspecified ::
    if (w.every((x) => x === 0)) return true;
    // Loopback ::1
    if (w.slice(0, 7).every((x) => x === 0) && w[7] === 1) return true;
    // IPv4-mapped ::ffff:0:0/96, IPv4-compatible ::/96, NAT64 64:ff9b::/96
    const isV4Mapped = w.slice(0, 5).every((x) => x === 0) && w[5] === 0xffff;
    const isV4Compat = w.slice(0, 6).every((x) => x === 0);
    const isNat64 =
      w[0] === 0x0064 &&
      w[1] === 0xff9b &&
      w[2] === 0 &&
      w[3] === 0 &&
      w[4] === 0 &&
      w[5] === 0;
    if (isV4Mapped || isV4Compat || isNat64) {
      const embedded = `${w[6] >> 8}.${w[6] & 0xff}.${w[7] >> 8}.${w[7] & 0xff}`;
      return isBlockedIpv4(embedded);
    }
    // ULA fc00::/7
    if ((w[0] & 0xfe00) === 0xfc00) return true;
    // Link-local fe80::/10
    if ((w[0] & 0xffc0) === 0xfe80) return true;
    // Site-local deprecated fec0::/10
    if ((w[0] & 0xffc0) === 0xfec0) return true;
    // Multicast ff00::/8
    if ((w[0] & 0xff00) === 0xff00) return true;
    // Documentation 2001:db8::/32
    if (w[0] === 0x2001 && w[1] === 0x0db8) return true;
    // 6to4 2002::/16 (check embedded IPv4)
    if (w[0] === 0x2002) {
      const embedded = `${w[1] >> 8}.${w[1] & 0xff}.${w[2] >> 8}.${w[2] & 0xff}`;
      return isBlockedIpv4(embedded);
    }
    return false;
  }
  return true;
}

export function normalizeTargetUrl(rawInput) {
  const raw = cleanInput(rawInput, 512);
  if (!raw) throw makeAuditError('missing_url', 'Enter a public domain or URL to inspect.', 400);
  if (/\s/.test(raw)) throw makeAuditError('invalid_url', 'URL cannot contain spaces.', 400);
  if (raw.includes('\\')) {
    throw makeAuditError('invalid_url', 'URL cannot contain backslashes.', 400);
  }

  // Reject explicit non-http(s) schemes (file://, ftp://, gopher://, javascript:, data:, etc.)
  const schemeMatch = raw.match(/^([a-z][a-z0-9+.-]*):/i);
  if (schemeMatch && !['http', 'https'].includes(schemeMatch[1].toLowerCase())) {
    throw makeAuditError('unsupported_protocol', 'Only http:// and https:// URLs are supported.', 400);
  }

  // Block raw userinfo credentials before URL parsing to defeat user@host tricks
  const withoutScheme = raw.replace(/^https?:\/\//i, '');
  const authorityPart = withoutScheme.split(/[/?#]/)[0];
  if (authorityPart.includes('@')) {
    throw makeAuditError('unsafe_url', 'URLs with embedded credentials are not allowed.', 400);
  }

  const withScheme = schemeMatch ? raw : `https://${raw}`;
  let parsed;
  try {
    parsed = new URL(withScheme);
  } catch {
    throw makeAuditError('invalid_url', 'Enter a valid public domain or URL (for example, example.com).', 400);
  }

  if (!['http:', 'https:'].includes(parsed.protocol)) {
    throw makeAuditError('unsupported_protocol', 'Only http:// and https:// URLs are supported.', 400);
  }
  if (parsed.username || parsed.password) {
    throw makeAuditError('unsafe_url', 'URLs with credentials are not allowed.', 400);
  }
  if (parsed.port) {
    throw makeAuditError('unsafe_port', 'Custom ports are not allowed.', 400);
  }

  const host = parsed.hostname.toLowerCase().replace(/\.+$/, '');
  if (!host) throw makeAuditError('invalid_url', 'Missing hostname.', 400);

  // Block raw IP literals (v4, v6, bracketed, integer, hex, octal)
  const unbracketed = host.replace(/^\[|\]$/g, '');
  if (
    net.isIP(unbracketed) !== 0 ||
    /^(?:0x[0-9a-f]+|0[0-7]+|\d+)$/i.test(unbracketed) ||
    /^(?:(?:0x[0-9a-f]+|0[0-7]+|\d+)\.){1,3}(?:0x[0-9a-f]+|0[0-7]+|\d+)$/i.test(unbracketed)
  ) {
    throw makeAuditError(
      'unsafe_host',
      'Direct IP addresses are blocked. Enter a public domain name.',
      400,
    );
  }

  // Block localhost and internal/reserved hostnames
  if (
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host.endsWith('.home.arpa') ||
    host === 'metadata.google.internal' ||
    host === 'metadata' ||
    host === 'instance-data'
  ) {
    throw makeAuditError('unsafe_host', 'Local and internal hostnames are blocked.', 400);
  }

  // Require valid public DNS hostname with alphabetic or punycode TLD
  if (
    !/^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+(?:[a-z]{2,63}|xn--[a-z0-9-]{2,59})$/.test(
      host,
    )
  ) {
    throw makeAuditError(
      'invalid_url',
      'Enter a valid public domain name (for example, example.com).',
      400,
    );
  }

  parsed.hash = '';
  return parsed;
}

export async function validateTargetUrl(rawInput, { lookup = dns.lookup } = {}) {
  const url =
    rawInput instanceof URL ? normalizeTargetUrl(rawInput.toString()) : normalizeTargetUrl(rawInput);
  const host = url.hostname.toLowerCase().replace(/\.+$/, '');

  let records;
  try {
    records = await lookup(host, { all: true, verbatim: true });
  } catch {
    throw makeAuditError('dns_failed', `Could not resolve DNS for ${host}.`, 422);
  }

  if (!Array.isArray(records) || records.length === 0) {
    throw makeAuditError('dns_failed', `No public DNS records found for ${host}.`, 422);
  }

  for (const rec of records) {
    const ip = typeof rec === 'string' ? rec : rec?.address;
    if (!ip || isBlockedIp(ip)) {
      throw makeAuditError(
        'ssrf_blocked',
        `Host ${host} resolves to a non-public IP address and is blocked.`,
        400,
      );
    }
  }

  return { url, host, ips: records.map((r) => (typeof r === 'string' ? r : r.address)) };
}

async function readBoundedBody(response, maxBytes = DEFAULT_MAX_BODY_BYTES) {
  if (!response.body || typeof response.body.getReader !== 'function') {
    const text = await response.text();
    const buf = Buffer.from(text, 'utf8');
    if (buf.length > maxBytes) {
      return { text: buf.subarray(0, maxBytes).toString('utf8'), truncated: true, bytes: maxBytes };
    }
    return { text, truncated: false, bytes: buf.length };
  }
  const reader = response.body.getReader();
  const chunks = [];
  let bytes = 0;
  let truncated = false;
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      const chunk = Buffer.from(value);
      if (bytes + chunk.length > maxBytes) {
        const remaining = maxBytes - bytes;
        if (remaining > 0) chunks.push(chunk.subarray(0, remaining));
        bytes = maxBytes;
        truncated = true;
        await reader.cancel();
        break;
      }
      chunks.push(chunk);
      bytes += chunk.length;
    }
  } finally {
    try {
      reader.releaseLock();
    } catch {
      // ignore lock release error
    }
  }
  return { text: Buffer.concat(chunks).toString('utf8'), truncated, bytes };
}

export async function safeFetch(
  inputUrl,
  {
    optional = false,
    fetchImpl = globalThis.fetch,
    lookup = dns.lookup,
    timeoutMs = DEFAULT_TIMEOUT_MS,
    maxBodyBytes = DEFAULT_MAX_BODY_BYTES,
    maxRedirects = DEFAULT_MAX_REDIRECTS,
  } = {},
) {
  let currentUrl = inputUrl instanceof URL ? inputUrl : new URL(String(inputUrl));
  const hops = [];

  for (let hop = 0; hop <= maxRedirects; hop += 1) {
    const validated = await validateTargetUrl(currentUrl, { lookup });
    hops.push(validated.url.toString());

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    let response;
    let bodyResult = { text: '', truncated: false, bytes: 0 };

    try {
      response = await fetchImpl(validated.url.toString(), {
        method: 'GET',
        redirect: 'manual',
        signal: controller.signal,
        headers: {
          'User-Agent': USER_AGENT,
          Accept: 'text/html,text/plain,application/xhtml+xml;q=0.9,*/*;q=0.5',
          'Accept-Language': 'en-US,en;q=0.8',
        },
      });

      if ([301, 302, 303, 307, 308].includes(response.status)) {
        const location = response.headers?.get?.('location');
        if (!location) {
          throw makeAuditError('redirect_invalid', 'Server returned redirect without Location header.', 502);
        }
        if (hop === maxRedirects) {
          throw makeAuditError('redirect_limit', `Too many redirects (max ${maxRedirects}).`, 502);
        }
        currentUrl = new URL(location, validated.url);
        continue;
      }

      if (response.ok) {
        bodyResult = await readBoundedBody(response, maxBodyBytes);
      }
    } catch (err) {
      if (err?.name === 'AbortError') {
        if (optional) {
          return {
            ok: false,
            status: 408,
            url: validated.url.toString(),
            body: '',
            contentType: '',
            truncated: false,
            bytes: 0,
            hops,
          };
        }
        throw makeAuditError('timeout', `Timed out after ${timeoutMs}ms fetching ${validated.host}.`, 504);
      }
      if (err?.code) throw err;
      if (optional) {
        return {
          ok: false,
          status: 0,
          url: validated.url.toString(),
          body: '',
          contentType: '',
          truncated: false,
          bytes: 0,
          hops,
        };
      }
      throw makeAuditError('fetch_failed', `Could not connect to ${validated.host}.`, 502);
    } finally {
      clearTimeout(timer);
    }

    const contentType = response.headers?.get?.('content-type') || '';
    if (!response.ok) {
      if (optional) {
        return {
          ok: false,
          status: response.status,
          url: validated.url.toString(),
          body: '',
          contentType,
          truncated: false,
          bytes: 0,
          hops,
        };
      }
      throw makeAuditError(`http_${response.status}`, `Site returned HTTP ${response.status}.`, 502);
    }

    return {
      ok: true,
      status: response.status,
      url: validated.url.toString(),
      body: bodyResult.text,
      contentType,
      truncated: bodyResult.truncated,
      bytes: bodyResult.bytes,
      hops,
    };
  }

  throw makeAuditError('redirect_limit', `Too many redirects (max ${maxRedirects}).`, 502);
}
