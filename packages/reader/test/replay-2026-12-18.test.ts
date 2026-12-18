// Replays fixtures/mainnet-2026-12-18.json: the first recording with Templar Precept pools (Q11),
// RedStone fair prices (Q10) and the Reflector build check (Q6). Offline.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { replayChain, replayHorizon, type Recording } from '../src/source.ts';
import { scanAll, liveFindings } from '../src/scanall.ts';

const rec: Recording = JSON.parse(readFileSync(new URL('../fixtures/mainnet-2026-12-18.json', import.meta.url), 'utf8'));
const snap = await scanAll(replayChain(rec), replayHorizon(rec));
const USPC_POOL = 'CAQUAPB65UWMBBXGLANN7PCJ5XI6W2RKNMP6EAD3BIWD2RYEU6G755NZ';
const row = (pool: string | null, c: string, d: string, scenario: string, g: 'self' | 'anchored' = 'self') =>
  snap.results.find(r => (!pool || r.pool === pool) && r.collateral.code === c && r.debt.code === d && r.scenario === scenario && r.guardTarget === g)!;

test('disclosure gate: no live configuration scores CRITICAL or HIGH', () => {
  assert.deepEqual(liveFindings(snap), []);
});

test('discovery: 3 Blend pools and the 5 active Templar Precept pools, each confirmed by its own factory', () => {
  assert.equal(snap.pools.length, 8);
  const templar = snap.pools.filter(p => p.version === 'precept v0.1.1');
  assert.equal(templar.length, 5);
  assert.ok(templar.every(p => p.foundVia.some(v => v.includes('Templar-Protocol/precept'))));
});

test('custom Soroban tokens (earnUSDC, deJAAA) are skipped with the reason, not crashed on', () => {
  for (const code of ['earnUSDC', 'deJAAA']) {
    const s = snap.skipped.find(k => k.collateral === code);
    assert.ok(s, code);
    assert.match(s!.reason, /custom Soroban token .* no SDEX order book/);
  }
});

test('USPC (Templar, live collateral): not SDEX-priced, safe listing $0 because no bids exist', () => {
  const r = row(USPC_POOL, 'USPC', 'USDC', 'actual');
  assert.equal(r.priceSource, 'external');
  assert.equal(r.tier, 'n/a');
  assert.equal(r.binding, 'liquidation');
  assert.equal(r.bidLevels, 0);
  assert.equal(r.safeUsd, 0);
  assert.equal(r.cFactor, 0.9);
  assert.ok(r.assumptions.some(a => /fair price = the pool's own oracle adapter .*no RedStone price, so not an independent price/.test(a)));
  assert.ok(r.assumptions.some(a => /Templar oracle adapter .*Precept v0\.1\.1 adapter, wasm matches/.test(a)));
});

test('CETES fair price comes from RedStone, with the issuer caveat; Reflector build verified (Q6)', () => {
  const r = row(null, 'CETES', 'USDC', 'what-if');
  assert.ok(r.assumptions.some(a => /fair price = RedStone SEP-40 .*issuer's \(Etherfuse\) price API/.test(a)));
  assert.ok(r.assumptions.some(a => /empty windows do not repeat .*v7\.1\.0 \(pulse\), wasm verified/.test(a)));
  assert.equal(r.provenance.reflectorWasm, '25fc306065cbb9b05461db78ec259802cb916053ba5b3ab911b0a72dd1a81439');
});

test('AQUA has no RedStone feed: falls back to Reflector, labelled as the oracle being assessed', () => {
  const r = row(null, 'AQUA', 'USDC', 'what-if');
  assert.ok(r.assumptions.some(a => /Reflector .*the oracle being assessed.*no RedStone price/.test(a)));
});

test('every CRITICAL row under an uncapped guard has a $0 safe listing (the AQUA inconsistency is gone)', () => {
  const crit = snap.results.filter(r => r.tier === 'CRITICAL' && r.guardTarget === 'self');
  assert.ok(crit.length > 0);
  for (const r of crit) assert.equal(r.safeUsd, 0, `${r.collateral.code}→${r.debt.code}`);
});
