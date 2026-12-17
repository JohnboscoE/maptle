// On-chain attestation of a scan (MAPTLE.md §10, "floor"): one Stellar testnet
// transaction per published snapshot.
//
//   memo (hash)            sha256 of snapshots/<file>.json, byte for byte (= `sha256sum`)
//   data maptle:snapshot   the same 32 bytes, kept on the account as the latest value
//   data maptle:ledger     mainnet ledger the scan read, as text
//   data <pool contract>   sha256 of that pool's section (see poolSection), one entry per pool
//
// Anyone can recompute every hash from the snapshot file and compare it with the
// transaction on Horizon: `npm run verify`.

import { createHash } from 'node:crypto';
import { TransactionBuilder, Operation, Memo, BASE_FEE, type Account, type Transaction } from '@stellar/stellar-sdk';
import { liveFindings } from './scanall.ts';

export const SNAPSHOT_KEY = 'maptle:snapshot';
export const LEDGER_KEY = 'maptle:ledger';
const MAX_OPS = 100; // Stellar's per-transaction limit

const sha256 = (b: string | Uint8Array) => createHash('sha256').update(b).digest();

export interface Digest {
  snapshot: Buffer;                        // sha256 of the file bytes
  ledger: number;                          // mainnet ledger of the scan
  pools: { id: string; hash: Buffer }[];   // sha256 of each pool's section
}

/**
 * The part of a snapshot that belongs to one pool, serialised as compact JSON in
 * the snapshot's own key order. Computed from the parsed file, so it is reproducible
 * from the published JSON alone.
 */
export function poolSection(snap: any, poolId: string): string {
  return JSON.stringify({
    ledger: snap.ledger,
    pool: snap.pools.find((p: any) => p.id === poolId),
    results: snap.results.filter((r: any) => r.pool === poolId),
    skipped: snap.skipped.filter((s: any) => s.pool === poolId),
  });
}

export function digestSnapshot(bytes: Uint8Array): Digest {
  const snap = JSON.parse(Buffer.from(bytes).toString('utf8'));
  return {
    snapshot: sha256(bytes),
    ledger: snap.ledger,
    pools: snap.pools.map((p: any) => ({ id: p.id, hash: sha256(poolSection(snap, p.id)) })),
  };
}

/** Throws if any live configuration scores CRITICAL or HIGH: nothing about it is published. */
export function assertPublishable(snap: any): void {
  const n = liveFindings(snap).length;
  if (n) throw new Error(`${n} live configuration(s) score CRITICAL or HIGH: not publishing (MAPTLE.md §14)`);
}

/**
 * `timebounds` should come from the network's clock (Horizon `fetchTimebounds`), not the
 * local one: a machine clock 3 h behind made testnet reject the first attempt (tx_too_late).
 */
export function buildAttestation(d: Digest, source: Account, networkPassphrase: string,
  timebounds?: { minTime: number; maxTime: number }): Transaction {
  const ops = [
    Operation.manageData({ name: SNAPSHOT_KEY, value: d.snapshot }),
    Operation.manageData({ name: LEDGER_KEY, value: String(d.ledger) }),
    ...d.pools.map(p => Operation.manageData({ name: p.id, value: p.hash })),
  ];
  if (ops.length > MAX_OPS) throw new Error(`${d.pools.length} pools need ${ops.length} operations; the limit is ${MAX_OPS}`);
  const b = new TransactionBuilder(source, { fee: BASE_FEE, networkPassphrase, timebounds }).addMemo(Memo.hash(d.snapshot));
  for (const op of ops) b.addOperation(op);
  return (timebounds ? b : b.setTimeout(300)).build();
}

/** A transaction's hash as hex. stellar-sdk v17 returns a Uint8Array, whose own toString gives "1,2,3". */
export const txHashHex = (tx: Transaction) => Buffer.from(tx.hash()).toString('hex');

export interface HorizonTx { successful: boolean; memo_type: string; memo?: string }
export interface HorizonOp { type: string; name?: string; value?: string }

/** Compares a snapshot's digest with the transaction as Horizon serves it. Returns the problems; empty = verified. */
export function verifyAttestation(d: Digest, tx: HorizonTx, ops: HorizonOp[]): string[] {
  const problems: string[] = [];
  if (!tx.successful) problems.push('transaction did not succeed');
  const memo = tx.memo_type === 'hash' && tx.memo ? Buffer.from(tx.memo, 'base64') : null;
  if (!memo || !memo.equals(d.snapshot)) problems.push(`memo does not match the snapshot's sha256 ${d.snapshot.toString('hex')}`);

  const data = new Map(ops.filter(o => o.type === 'manage_data' && o.name)
    .map(o => [o.name!, o.value ? Buffer.from(o.value, 'base64') : Buffer.alloc(0)]));
  const expect = (name: string, value: Buffer) => {
    const got = data.get(name);
    if (!got) problems.push(`no data entry ${name}`);
    else if (!got.equals(value)) problems.push(`data entry ${name} does not match`);
  };
  expect(SNAPSHOT_KEY, d.snapshot);
  expect(LEDGER_KEY, Buffer.from(String(d.ledger)));
  for (const p of d.pools) expect(p.id, p.hash);
  return problems;
}
