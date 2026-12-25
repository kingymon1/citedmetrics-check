import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..');

function walkFiles(dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === '.git' || entry.name === 'node_modules') continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walkFiles(full, out);
    else out.push(full);
  }
  return out;
}

test('Repository hygiene: zero runtime dependencies, zero em/en-dashes, zero legacy price leaks, zero secrets', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'package.json'), 'utf8'));
  assert.equal(Object.keys(pkg.dependencies || {}).length, 0, 'Must have zero runtime dependencies');

  const stalePrice = `${String.fromCharCode(36)}950`;
  const secretRe =
    /\b(sk-[A-Za-z0-9]{20,}|pplx-[A-Za-z0-9]{20,}|ghp_[A-Za-z0-9]{20,}|gho_[A-Za-z0-9]{20,}|re_[A-Za-z0-9]{20,}|vercel_blob_rw_[A-Za-z0-9_-]{10,})\b/;

  const files = walkFiles(REPO_ROOT);
  for (const f of files) {
    const rel = path.relative(REPO_ROOT, f);
    const txt = fs.readFileSync(f, 'utf8');
    assert.equal(/[\u2014\u2013]/.test(txt), false, `Em/en-dash found in ${rel}`);
    assert.equal(txt.includes(stalePrice), false, `Legacy stale price found in ${rel}`);
    assert.equal(secretRe.test(txt), false, `Secret-like token found in ${rel}`);
  }
});
