// The web page's "Verify in your browser" (apps/web/src/lib/verify.ts) recomputes the per-pool hashes
// with its own copy of poolSection. It must stay byte-identical to attest.ts, or the page would report
// mismatches that `npm run verify` doesn't.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { poolSection as cli } from '../src/attest.ts';
import { poolSection as web } from '../../../apps/web/src/lib/verify.ts';

const dir = new URL('../../../snapshots/attested/', import.meta.url);
for (const f of readdirSync(dir).filter(f => f.endsWith('.json'))) {
  test(`web poolSection matches attest.ts for every pool in ${f}`, () => {
    const snap = JSON.parse(readFileSync(new URL(f, dir), 'utf8'));
    for (const p of snap.pools) assert.equal(web(snap, p.id), cli(snap, p.id), p.id);
  });
}
