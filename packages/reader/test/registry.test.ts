import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { scValToNative, xdr } from '@stellar/stellar-sdk';
import { registryEntries, entryVal, riskVal, fixed7 } from '../src/registry.ts';

const snap = JSON.parse(readFileSync(new URL('../../../snapshots/attested/66041085.json', import.meta.url), 'utf8'));
const entries = registryEntries(snap);
const YB = 'CCCCIQSDILITHMM7PBSLVDT5MISSY7R26MNZXCX4H7J5JQ5FPIYOGYFS';

test('one entry per (pool, collateral, debt, scenario): the deployed and anchored rows merge', () => {
  assert.equal(entries.length, snap.results.length / 2);
  const keys = new Set(entries.map(e => JSON.stringify(e.key)));
  assert.equal(keys.size, entries.length);
});

test('a what-if row keeps both readings of the guard, in 7-decimal fixed point', () => {
  const rows = snap.results.filter((r: any) => r.pool === YB && r.collateral.code === 'EURC' && r.debt.code === 'XLM' && r.scenario === 'what-if');
  const self = rows.find((r: any) => r.guardTarget === 'self'), anch = rows.find((r: any) => r.guardTarget === 'anchored');
  const e = entries.find(e => e.key.pool === YB && e.key.collateral === self.collateral.sac && e.key.debt === self.debt.sac && e.key.scenario === 'WhatIf')!;
  assert.equal(e.risk.cFactor, 9_000_000n);
  assert.equal(e.risk.sdexPriced, true);
  assert.equal(e.risk.deployed.tier, ({ CRITICAL: 'Critical', WATCH: 'Watch', OK: 'Ok' } as any)[self.tier]);
  assert.deepEqual(e.risk.deployed.safeUsd, { value: fixed7(self.safeUsd) });
  assert.deepEqual(e.risk.anchored.safeUsd, { value: fixed7(anch.safeUsd) });
  assert.equal(e.risk.deployed.binding, 'Liquidation');
});

test('unbounded and not-applicable values stay distinct', () => {
  const notColl = entries.find(e => e.risk.deployed.binding === 'NotCollateral')!;
  assert.deepEqual(notColl.risk.deployed.safeUsd, { unbounded: true });
  const nullCap = snap.results.some((r: any) => r.safeAnchoredCap === null);
  if (nullCap) assert.ok(entries.some(e => 'notApplicable' in e.risk.safeAnchoredCap));
  assert.ok(entries.some(e => 'unbounded' in e.risk.safeAnchoredCap));
});

test('fixed7 refuses non-finite numbers rather than writing garbage', () => {
  assert.throws(() => fixed7(Infinity));
  assert.equal(fixed7(0.4814814814814814), 4_814_815n);
});

test('entries encode as contracttype values: sorted field symbols, enums as [variant, ...]', () => {
  const v = entryVal(entries[0]);
  // stellar-sdk v17: XDR values are plain objects ({ type, map }, { type, sym }).
  const any = v as any;
  assert.equal(any.type, 'scvMap');
  const names = (m: any) => m.map.map((e: any) => String(e.key.sym));
  assert.deepEqual(names(any), ['key', 'risk']);
  const risk = any.map.find((e: any) => String(e.key.sym) === 'risk').val;
  assert.deepEqual(names(risk), ['anchored', 'c_factor', 'deployed', 'safe_anchored_cap', 'sdex_priced']);
  const native = scValToNative(v);
  assert.ok(['Actual', 'WhatIf'].includes(native.key.scenario[0]));
  assert.ok(['NotApplicable', 'Ok', 'Watch', 'High', 'Critical'].includes(native.risk.deployed.tier[0]));
});

// Recorded from the deployed contract on testnet (simulation of latest() and get_current()).
test('replay: the deployed registry returns exactly the risk we encode, stamped with the attested snapshot', () => {
  const rec = JSON.parse(readFileSync(new URL('../fixtures/registry-testnet-2026-12-17.json', import.meta.url), 'utf8'));
  const atts = JSON.parse(readFileSync(new URL('../../../snapshots/attestations.json', import.meta.url), 'utf8'));
  const sha = atts.find((a: any) => a.ledger === snap.ledger).sha256;   // the attestation of the recorded publication's scan

  const latest = scValToNative(xdr.ScVal.fromXDR(rec.latest.xdr, 'base64'));
  assert.equal(Buffer.from(latest.snapshot).toString('hex'), sha);
  assert.equal(latest.entries, entries.length);
  assert.equal(latest.ledger, snap.ledger);

  const record = xdr.ScVal.fromXDR(rec.getCurrent.xdr, 'base64') as any;
  const risk = record.map.find((f: any) => String(f.key.sym) === 'risk').val;
  const expected = entries.find(e => JSON.stringify(e.key) === JSON.stringify(rec.key))!;
  assert.equal(risk.toXDR('base64'), riskVal(expected.risk).toXDR('base64'));
  assert.equal(scValToNative(record).ledger, snap.ledger);
});
