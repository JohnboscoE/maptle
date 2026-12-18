// scanAll on the recorded mainnet snapshot. No network.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { replayChain, replayHorizon, type Recording } from '../src/source.ts';
import { BLEND } from '../src/known.ts';  // the Dec 17 recording predates Templar coverage
import { scanAll, resultStatus, toJson, liveFindings, type ResultRow } from '../src/scanall.ts';

const rec: Recording = JSON.parse(readFileSync(new URL('../fixtures/mainnet-2026-12-17.json', import.meta.url), 'utf8'));
const snap = await scanAll(replayChain(rec), replayHorizon(rec), { sources: [BLEND] });

const YB = 'CCCCIQSDILITHMM7PBSLVDT5MISSY7R26MNZXCX4H7J5JQ5FPIYOGYFS';
const MAIN = 'CBAKAZUEJBAFA2DCGBRS2WKJT3FNIMJBHTFL76AY7XMAVEINQNNIQWAO';

test('status: CRITICAL/HIGH on an incomplete ask ladder is inconclusive, not a finding', () => {
  assert.equal(resultStatus('CRITICAL', false, 'sdex'), 'inconclusive');
  assert.equal(resultStatus('HIGH', false, 'sdex'), 'inconclusive');
  assert.equal(resultStatus('CRITICAL', true, 'sdex'), 'ok');
  assert.equal(resultStatus('OK', false, 'sdex'), 'ok');
});

test('status: an oracle not priced from SDEX makes the manipulation result not applicable', () => {
  assert.equal(resultStatus('CRITICAL', true, 'external'), 'not-applicable');
  assert.equal(resultStatus('OK', true, 'unknown'), 'not-applicable');
});

test('scanAll covers every discovered pool', () => {
  assert.equal(snap.pools.length, 3);
  assert.ok(snap.ledger > 66_000_000);
});

test('each scored pair is reported under the deployed guard and the anchored fix (Q7)', () => {
  const xlmMain = snap.results.filter(r => r.pool === MAIN && r.collateral.code === 'XLM' && r.debt.code === 'USDC' && r.scenario === 'actual');
  assert.deepEqual(xlmMain.map(r => r.guardTarget).sort(), ['anchored', 'self']);
});

test('disabled collateral gets an actual row and a labelled what-if row', () => {
  const ustry = snap.results.filter(r => r.pool === YB && r.collateral.code === 'USTRY' && r.debt.code === 'USDC');
  const actual = ustry.find(r => r.scenario === 'actual')!;
  const whatIf = ustry.find(r => r.scenario === 'what-if' && r.guardTarget === 'self')!;
  assert.equal(actual.binding, 'not-collateral');
  assert.equal(whatIf.cFactor, 0.9);
  assert.equal(whatIf.tier, 'CRITICAL');
  assert.ok(whatIf.assumptions.some(a => a.startsWith('WHAT-IF')));
});

test('deep books are read in full: XLM asks are complete beyond 200 levels', () => {
  const r = snap.results.find(r => r.pool === MAIN && r.collateral.code === 'XLM')!;
  assert.equal(r.depthComplete.asks, true);
  assert.ok(r.askLevels > 200, `levels ${r.askLevels}`);
});

test('the book quote asset is not scored as collateral against itself', () => {
  assert.ok(!snap.results.some(r => r.collateral.code === 'USDC'));
  assert.ok(snap.skipped.some(s => s.collateral === 'USDC' && /quote asset/.test(s.reason)));
});

test('every result carries provenance', () => {
  for (const r of snap.results) {
    assert.ok(r.provenance.poolLedger > 0 && r.provenance.orderBook.startsWith('https://'));
  }
});

test('JSON output keeps unbounded values readable instead of null', () => {
  const json = toJson(snap);
  const back = JSON.parse(json);
  const actual = back.results.find((r: any) => r.pool === YB && r.collateral.code === 'USTRY' && r.scenario === 'actual');
  assert.equal(actual.safeUsd, 'unbounded');
});

// ---------------------------------------------------------------- the four fixes on real data

const MAIN_POOL = 'CBAKAZUEJBAFA2DCGBRS2WKJT3FNIMJBHTFL76AY7XMAVEINQNNIQWAO';

test('fix 1: assets the oracle prices off-chain get no manipulation tier, only a liquidation limit', () => {
  const eurc = snap.results.filter(r => r.pool === MAIN_POOL && r.collateral.code === 'EURC');
  assert.ok(eurc.length > 0);
  for (const r of eurc) {
    assert.equal(r.priceSource, 'external');
    assert.equal(r.status, 'not-applicable');
    assert.equal(r.tier, 'n/a');
    assert.equal(r.costUsd, null);
    assert.ok(r.binding === 'liquidation' || r.binding === 'not-collateral');
  }
});

test('fix 2: collateral the pool oracle cannot price is skipped with the reason', () => {
  assert.ok(!snap.results.some(r => r.pool === YB && r.collateral.code === 'PYUSD'));
  assert.ok(snap.skipped.some(s => s.pool === YB && s.collateral === 'PYUSD' && /not priced by the pool's oracle/.test(s.reason)));
});

test('fix 3: an On-Ice pool lends nothing today, so its actual rows extract nothing', () => {
  for (const r of snap.results.filter(r => r.pool === YB && r.scenario === 'actual' && r.status !== 'not-applicable')) {
    assert.equal(r.borrowingEnabled, false);
    assert.equal(r.extractableUsd, 0);
  }
});

const row = (over: Partial<ResultRow>) => ({ scenario: 'actual', status: 'ok', tier: 'OK', ...over }) as ResultRow;

test('fix 4: live findings are actual-config CRITICAL/HIGH rows, inconclusive ones included (err on the side of disclosure)', () => {
  const rows = [
    row({ tier: 'CRITICAL' }), row({ tier: 'HIGH' }),
    row({ tier: 'CRITICAL', scenario: 'what-if' }), row({ tier: 'CRITICAL', status: 'inconclusive' }),
    row({ tier: 'WATCH' }), row({ tier: 'n/a', status: 'not-applicable' }),
  ];
  assert.deepEqual(liveFindings({ results: rows } as any).map(r => `${r.tier}/${r.status}`),
    ['CRITICAL/ok', 'HIGH/ok', 'CRITICAL/inconclusive']);
});

test('regression: the 22 false positives of 2026-12-17 are gone', () => {
  assert.deepEqual(liveFindings(snap), []);
});

test('an unpriced collateral is skipped once per pool, not once per pair', () => {
  assert.equal(snap.skipped.filter(s => s.pool === YB && s.collateral === 'PYUSD').length, 1);
});

test('the scan is dated by the ledger close time from Horizon, not the local clock', async () => {
  const withLedger: Recording = { ...rec, horizonGets: { ...rec.horizonGets,
    // illustrative Horizon response, added for this test
    [`/ledgers/${snap.ledger}`]: { url: 'test', body: { closed_at: '2026-12-17T08:25:00Z' } } } };
  const s = await scanAll(replayChain(withLedger), replayHorizon(withLedger), { sources: [BLEND] });
  assert.equal(s.ledgerClosedAt, '2026-12-17T08:25:00Z');
  assert.equal(snap.ledgerClosedAt, undefined); // the old recording lacks it, and the scan still completes
});
