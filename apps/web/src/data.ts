// The page shows the latest attested scan: the file whose sha256 is in a testnet transaction
// (snapshots/attestations.json). Every number below comes from that file.

import attestations from '../../../snapshots/attestations.json';
import registryLog from '../../../snapshots/registry.json';

const files = import.meta.glob('../../../snapshots/attested/*.json', { eager: true, import: 'default' }) as Record<string, Snapshot>;

export interface Asset { code: string; issuer: string | null; sac: string }
export interface Row {
  pool: string; collateral: Asset; debt: Asset;
  scenario: 'actual' | 'what-if'; cFactor: number; guardTarget: 'self' | 'anchored';
  priceSource: string; tier: string; status: string;
  safeUsd: number | 'unbounded'; binding: 'manipulation' | 'liquidation' | 'not-collateral';
}
export interface Pool { id: string; version: string; status: number | null; foundVia: string[]; reserves: string[] }
export interface Snapshot { ledger: number; ledgerClosedAt?: string; pools: Pool[]; results: Row[] }

export const attestation = attestations[attestations.length - 1];
/** The registry contract, if this snapshot has been published to it. */
export const registry = registryLog.publications.some(p => p.sha256 === attestation.sha256)
  ? { contractId: registryLog.contractId, wasmHash: registryLog.wasmHash } : null;
const path = Object.keys(files).find(p => p.endsWith(`/${attestation.ledger}.json`));
if (!path) throw new Error(`attested snapshot ${attestation.file} is missing`);
export const snapshot = files[path];

/** One line of the table: a (collateral, debt, scenario) under both readings of the guard. */
export interface Line { key: string; today: Row; anchored: Row }

export function lines(poolId: string): Line[] {
  const byKey = new Map<string, Partial<Line>>();
  for (const r of snapshot.results) {
    if (r.pool !== poolId) continue;
    const key = [r.collateral.sac, r.debt.sac, r.scenario].join('|');
    const l = byKey.get(key) ?? { key };
    if (r.guardTarget === 'self') l.today = r; else l.anchored = r;
    byKey.set(key, l);
  }
  return [...byKey.values()].filter((l): l is Line => !!l.today && !!l.anchored);
}

// Blend pool status codes (blend-contracts-v2 pool/src/pool/status.rs); above 1 disables borrowing.
const STATUS: Record<number, string> = {
  0: 'Active (admin)', 1: 'Active', 2: 'On ice (admin)', 3: 'On ice', 4: 'Frozen (admin)', 5: 'Frozen', 6: 'Setup',
};
export const poolStatus = (s: number | null) => s == null ? 'Status unknown'
  : `${STATUS[s] ?? `Status ${s}`}${s > 1 ? ': borrowing disabled' : ''}`;

export function poolName(p: Pool): string {
  const seed = p.foundVia.map(v => /seed (\S+)/.exec(v)?.[1]).find(Boolean);
  if (seed) return seed;
  if (p.foundVia.some(v => v.startsWith('reward-zone'))) return `Reward-zone pool (${p.version})`;
  return `Pool ${p.id.slice(0, 6)}`;
}

export const usd = (v: number | 'unbounded') => v === 'unbounded' ? 'No limit'
  : v.toLocaleString('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });

export const BINDING: Record<Row['binding'], string> = {
  manipulation: 'Price manipulation',
  liquidation: 'Liquidation depth',
  'not-collateral': 'Not usable as collateral',
};

export const short = (id: string) => `${id.slice(0, 6)}…${id.slice(-4)}`;
export const explorer = {
  mainnetContract: (id: string) => `https://stellar.expert/explorer/public/contract/${id}`,
  testnetTx: (h: string) => `https://stellar.expert/explorer/testnet/tx/${h}`,
  testnetContract: (id: string) => `https://stellar.expert/explorer/testnet/contract/${id}`,
};
