import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { replayChain, replayHorizon, type Recording } from '../src/source.ts';
import { BLEND } from '../src/known.ts';  // the Dec 17 recording predates Templar coverage
import { scanAll, toJson } from '../src/scanall.ts';
import { formatReport, fromJson, usd } from '../src/report.ts';

const rec: Recording = JSON.parse(readFileSync(new URL('../fixtures/mainnet-2026-12-17.json', import.meta.url), 'utf8'));
const snap = await scanAll(replayChain(rec), replayHorizon(rec), { sources: [BLEND] });
const text = formatReport(snap);

test('money: dollars with separators, unbounded and missing values spelled out', () => {
  assert.equal(usd(1003.27), '$1,003');
  assert.equal(usd(Infinity), 'unbounded');
  assert.equal(usd(null), '—');
});

test('a saved snapshot reads back with unbounded values as Infinity', () => {
  const back = fromJson(toJson(snap));
  const a = back.results.find(r => r.collateral.code === 'USTRY' && r.scenario === 'actual')!;
  assert.equal(a.safeUsd, Infinity);
  assert.equal(back.results.length, snap.results.length);
});

test('report names the ledger and every pool with its status', () => {
  assert.match(text, new RegExp(`ledger ${snap.ledger}`));
  for (const p of snap.pools) assert.match(text, new RegExp(p.id));
  assert.match(text, /On-Ice/);
});

test('report labels what-if rows and says they are hypothetical', () => {
  assert.match(text, /WHAT-IF c=0\.9/);
  assert.match(text, /hypothetical/i);
});

test('report shows off-SDEX oracles as not applicable rather than a tier', () => {
  assert.match(text, /EURC.*n\/a \(oracle not SDEX-priced\)/);
});

test('report lists skipped reserves with their reasons', () => {
  assert.match(text, /PYUSD.*not priced by the pool's oracle/);
});

test('report states there are no live findings when the gate is clear', () => {
  assert.match(text, /No live configuration scores CRITICAL or HIGH/);
});

test('report with a live finding shows a disclosure warning instead', () => {
  const r = snap.results.find(x => x.scenario === 'actual' && x.priceSource === 'sdex')!;
  const bad = { ...snap, results: [{ ...r, tier: 'CRITICAL' as const }] };
  const t = formatReport(bad);
  assert.match(t, /RESPONSIBLE DISCLOSURE/);
  assert.doesNotMatch(t, /No live configuration scores CRITICAL or HIGH/);
});
