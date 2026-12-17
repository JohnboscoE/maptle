import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { Keypair, Account, Networks } from '@stellar/stellar-sdk';
import { digestSnapshot, buildAttestation, verifyAttestation, assertPublishable, txHashHex, SNAPSHOT_KEY, LEDGER_KEY } from '../src/attest.ts';

const bytes = readFileSync(new URL('../../../snapshots/latest.json', import.meta.url));
const snap = JSON.parse(bytes.toString('utf8'));
const hex = (b: Uint8Array) => Buffer.from(b).toString('hex');

test('the snapshot digest is the sha256 of the file bytes, so sha256sum reproduces it', () => {
  const d = digestSnapshot(bytes);
  assert.equal(hex(d.snapshot), createHash('sha256').update(bytes).digest('hex'));
  assert.equal(d.ledger, snap.ledger);
  assert.deepEqual(d.pools.map(p => p.id), snap.pools.map((p: any) => p.id));
});

test('a pool hash changes only when that pool\'s rows change', () => {
  const before = digestSnapshot(bytes);
  const edited = structuredClone(snap);
  const row = edited.results.find((r: any) => r.pool === edited.pools[1].id);
  row.safeUsd += 1;
  const after = digestSnapshot(Buffer.from(JSON.stringify(edited)));
  assert.notEqual(hex(after.pools[1].hash), hex(before.pools[1].hash));
  assert.equal(hex(after.pools[0].hash), hex(before.pools[0].hash));
  assert.equal(hex(after.pools[2].hash), hex(before.pools[2].hash));
});

test('the attestation transaction carries the digest in its memo and one data entry per pool', () => {
  const d = digestSnapshot(bytes);
  const kp = Keypair.random();
  const tx = buildAttestation(d, new Account(kp.publicKey(), '100'), Networks.TESTNET);
  assert.equal(tx.memo.type, 'hash');
  assert.equal(hex(tx.memo.value as Buffer), hex(d.snapshot));
  const ops = tx.operations as any[];
  assert.ok(ops.every(o => o.type === 'manageData' && Buffer.byteLength(o.name) <= 64 && o.value.length <= 64));
  const byName = new Map(ops.map(o => [o.name, Buffer.from(o.value)]));
  assert.equal(hex(byName.get(SNAPSHOT_KEY)!), hex(d.snapshot));
  assert.equal(byName.get(LEDGER_KEY)!.toString(), String(d.ledger));
  for (const p of d.pools) assert.equal(hex(byName.get(p.id)!), hex(p.hash));
});

// Shaped like Horizon's /transactions/{hash} and /transactions/{hash}/operations records.
function horizonView(d: ReturnType<typeof digestSnapshot>) {
  const tx = { successful: true, memo_type: 'hash', memo: d.snapshot.toString('base64') };
  const ops = [
    { type: 'manage_data', name: SNAPSHOT_KEY, value: d.snapshot.toString('base64') },
    { type: 'manage_data', name: LEDGER_KEY, value: Buffer.from(String(d.ledger)).toString('base64') },
    ...d.pools.map(p => ({ type: 'manage_data', name: p.id, value: p.hash.toString('base64') })),
  ];
  return { tx, ops };
}

test('verification passes when the chain matches the file', () => {
  const d = digestSnapshot(bytes);
  const { tx, ops } = horizonView(d);
  assert.deepEqual(verifyAttestation(d, tx, ops), []);
});

test('verification names every mismatch when the file was altered', () => {
  const d = digestSnapshot(bytes);
  const { tx, ops } = horizonView(d);
  const edited = structuredClone(snap);
  edited.results.find((r: any) => r.pool === edited.pools[0].id).tier = 'OK?';
  const problems = verifyAttestation(digestSnapshot(Buffer.from(JSON.stringify(edited))), tx, ops);
  assert.ok(problems.some(p => /memo/.test(p)));
  assert.ok(problems.some(p => p.includes(snap.pools[0].id)));
  assert.ok(!problems.some(p => p.includes(snap.pools[1].id)));
});

test('verification fails a failed transaction', () => {
  const d = digestSnapshot(bytes);
  const { tx, ops } = horizonView(d);
  assert.ok(verifyAttestation(d, { ...tx, successful: false }, ops).length > 0);
});

test('nothing is published while a live configuration scores CRITICAL or HIGH (MAPTLE.md §14)', () => {
  assert.doesNotThrow(() => assertPublishable(snap));
  const bad = structuredClone(snap);
  const row = bad.results.find((r: any) => r.scenario === 'actual' && r.status !== 'not-applicable');
  row.tier = 'CRITICAL';
  assert.throws(() => assertPublishable(bad), /CRITICAL or HIGH/);
});

test('time bounds passed in (from the network clock) are used as given', () => {
  const d = digestSnapshot(bytes);
  const tx = buildAttestation(d, new Account(Keypair.random().publicKey(), '1'), Networks.TESTNET, { minTime: 0, maxTime: 2_000_000_000 });
  assert.deepEqual(tx.timeBounds, { minTime: '0', maxTime: '2000000000' });
});

// Recorded from testnet Horizon: the first real attestation (snapshot of mainnet ledger 66041085).
test('replay: the recorded testnet attestation verifies against the attested snapshot', () => {
  const rec = JSON.parse(readFileSync(new URL('../fixtures/attestation-testnet-2026-12-17.json', import.meta.url), 'utf8'));
  const log = JSON.parse(readFileSync(new URL('../../../snapshots/attestations.json', import.meta.url), 'utf8'));
  const a = log.find((x: any) => x.txHash === rec.tx.hash);
  const d = digestSnapshot(readFileSync(new URL(`../../../${a.file}`, import.meta.url)));
  assert.equal(d.snapshot.toString('hex'), a.sha256);
  assert.equal(rec.tx.source_account, a.account);
  assert.deepEqual(verifyAttestation(d, rec.tx, rec.ops), []);
});

test('a transaction hash is 64 hex characters (the SDK returns a Uint8Array)', () => {
  const tx = buildAttestation(digestSnapshot(bytes), new Account(Keypair.random().publicKey(), '1'), Networks.TESTNET, { minTime: 0, maxTime: 0 });
  assert.match(txHashHex(tx), /^[0-9a-f]{64}$/);
});
