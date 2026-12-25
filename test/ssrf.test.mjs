import test from 'node:test';
import assert from 'node:assert/strict';

import { isBlockedIp, normalizeTargetUrl, validateTargetUrl, safeFetch } from '../src/ssrf.mjs';

test('isBlockedIp blocks all non-public IPv4 and IPv6 ranges and allows public IPs', () => {
  const blocked = [
    '0.0.0.0',
    '10.0.0.1',
    '100.64.0.1',
    '127.0.0.1',
    '127.255.255.254',
    '169.254.169.254',
    '172.16.0.1',
    '172.31.255.255',
    '192.0.2.1',
    '192.168.1.1',
    '198.18.0.1',
    '224.0.0.1',
    '255.255.255.255',
    '::',
    '::1',
    '::ffff:127.0.0.1',
    '::ffff:169.254.169.254',
    '::ffff:10.0.0.1',
    '64:ff9b::127.0.0.1',
    '2002:7f00:0001::1',
    'fe80::1',
    'fc00::1',
    'fd12:3456:789a::1',
    'ff02::1',
    '2001:db8::1',
  ];
  for (const ip of blocked) {
    assert.equal(isBlockedIp(ip), true, `Expected IP ${ip} to be blocked`);
  }

  const allowed = ['1.1.1.1', '8.8.8.8', '93.184.216.34', '2606:4700:4700::1111'];
  for (const ip of allowed) {
    assert.equal(isBlockedIp(ip), false, `Expected public IP ${ip} to be allowed`);
  }
});

test('normalizeTargetUrl blocks all 20+ SSRF literal, scheme, credential, port, and localhost vectors', () => {
  const vectors = [
    '127.0.0.1',
    'http://127.0.0.1/',
    'localhost',
    'http://localhost/',
    'https://localhost./',
    'https://sub.localhost/',
    '0.0.0.0',
    'http://0.0.0.0/',
    '169.254.169.254',
    'http://169.254.169.254/latest/meta-data/',
    '10.0.0.1',
    '172.16.0.1',
    '192.168.1.1',
    '[::1]',
    'http://[::1]/',
    'http://[::ffff:127.0.0.1]/',
    'http://[fe80::1]/',
    'http://[fc00::1]/',
    'file:///etc/passwd',
    'ftp://example.com',
    'gopher://127.0.0.1',
    'javascript:alert(1)',
    'http://2130706433',
    'http://0x7f000001',
    'http://0177.0.0.1',
    'http://127.1',
    'https://user:pass@example.com/',
    'https://example.com@127.0.0.1/',
    'https://example.com:8443/',
    'http://metadata.google.internal/computeMetadata/v1/',
    'https://printer.local/',
    'https://service.internal/',
  ];

  for (const vector of vectors) {
    assert.throws(
      () => normalizeTargetUrl(vector),
      (err) => Boolean(err?.code),
      `Expected SSRF vector to throw: ${vector}`,
    );
  }
});

test('validateTargetUrl blocks domains whose DNS resolves to private/loopback/metadata IPs', async () => {
  const fakeLookupPrivate = async () => [{ address: '127.0.0.1', family: 4 }];
  await assert.rejects(
    () => validateTargetUrl('https://rebind.example.com/', { lookup: fakeLookupPrivate }),
    (err) => err.code === 'ssrf_blocked',
  );

  const fakeLookupMixed = async () => [
    { address: '93.184.216.34', family: 4 },
    { address: '169.254.169.254', family: 4 },
  ];
  await assert.rejects(
    () => validateTargetUrl('https://dual.example.com/', { lookup: fakeLookupMixed }),
    (err) => err.code === 'ssrf_blocked',
  );
});

test('safeFetch re-validates redirect targets and hard-blocks redirects to localhost, metadata, and file://', async () => {
  const publicLookup = async () => [{ address: '93.184.216.34', family: 4 }];

  const redirectTargets = [
    'http://127.0.0.1/admin',
    'http://localhost/secret',
    'http://169.254.169.254/latest/meta-data/',
    'file:///etc/passwd',
    'http://[::1]/',
  ];

  for (const loc of redirectTargets) {
    let calls = 0;
    const mockFetch = async () => {
      calls += 1;
      return {
        status: 302,
        ok: false,
        headers: { get: (k) => (k.toLowerCase() === 'location' ? loc : null) },
        text: async () => '',
      };
    };

    await assert.rejects(
      () => safeFetch('https://public.example.com/', { fetchImpl: mockFetch, lookup: publicLookup }),
      (err) => Boolean(err?.code),
      `Expected redirect to ${loc} to be blocked`,
    );
    assert.equal(calls, 1, `Must block redirect to ${loc} BEFORE issuing second fetch`);
  }
});
