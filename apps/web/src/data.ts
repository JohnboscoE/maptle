// The page shows the latest attested scan: the file whose sha256 is in a testnet transaction
// (snapshots/attestations.json). Every number below comes from that file.

import attestations from '../../../snapshots/attestations.json';
import registryLog from '../../../snapshots/registry.json';

// Lazy: each attested file becomes its own chunk, and only the latest is fetched (top-level await below).
const files = import.meta.glob('../../../snapshots/attested/*.json', { import: 'default' }) as Record<string, () => Promise<Snapshot>>;

export interface Asset { code: string; issuer: string | null; sac: string }
export interface Row {
  pool: string; collateral: Asset; debt: Asset;
  scenario: 'actual' | 'what-if'; cFactor: number; guardTarget: 'self' | 'anchored';
  priceSource: string; tier: string; status: string;
  safeUsd: number | 'unbounded'; binding: 'manipulation' | 'liquidation' | 'not-collateral';
  assumptions: string[];
}
export interface Pool { id: string; version: string; status: number | null; foundVia: string[]; reserves: string[] }
export interface Skipped { pool: string; collateral: string; reason: string }
export interface Snapshot { ledger: number; ledgerClosedAt?: string; pools: Pool[]; results: Row[]; skipped: Skipped[] }

/**
 * USDC by issuer, never by code (copycat issuers exist). Circle's issuer, as read on chain from the
 * SAC name() of a reserve in every scanned pool (MAPTLE.md §6).
 */
export const USDC_ISSUER = 'GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN';
export const isUsdc = (a: Asset) => a.code === 'USDC' && a.issuer === USDC_ISSUER;

export const attestation = attestations[attestations.length - 1];
/** The registry contract, if this snapshot has been published to it. */
export const registry = registryLog.publications.some(p => p.sha256 === attestation.sha256)
  ? { contractId: registryLog.contractId, wasmHash: registryLog.wasmHash } : null;
const path = Object.keys(files).find(p => p.endsWith(`/${attestation.ledger}.json`));
if (!path) throw new Error(`attested snapshot ${attestation.file} is missing`);
export const snapshot: Snapshot = await files[path]();

/** Collateral the scan skipped in a pool, with the reason. The quote asset (USDC) is left out: it is never scored as collateral. */
export const notScored = (poolId: string) =>
  (snapshot.skipped ?? []).filter(k => k.pool === poolId && !k.reason.startsWith('quote asset'));

/**
 * Does the pool's oracle wrapper have a deviation check (max_dev) for this collateral?
 *
 * The snapshot does not store max_dev as a number. The only record of it is the assumption
 * line that packages/reader/src/assess.ts writes on every row: "wrapper max_dev 0 read as no
 * deviation check — …" when there is none, "wrapper max_dev 10% compares …" when there is one.
 * This is the one place the page reads that text; if assess.ts changes the wording, change the
 * patterns here. 'unknown' (no line matched) is shown like a guarded row.
 *
 * Why it matters: the anchored reading keeps the asset's own max_dev. With max_dev 0 there is
 * nothing to anchor, so both readings are the same row and the anchored tier means nothing.
 */
export type DeviationCheck = 'none' | 'present' | 'unknown';

const NO_CHECK = /^wrapper max_dev 0 read as no deviation check\b/;
const HAS_CHECK = /^(wrapper max_dev [\d.]+% |HYPOTHETICAL: guard anchored )/;

export function deviationCheck(row: Pick<Row, 'assumptions'>): DeviationCheck {
  if (row.assumptions.some(a => NO_CHECK.test(a))) return 'none';
  if (row.assumptions.some(a => HAS_CHECK.test(a))) return 'present';
  return 'unknown';
}

/** One line of the table: a (collateral, debt, scenario) under both readings of the guard. */
export interface Line { key: string; today: Row; anchored: Row; check: DeviationCheck }

export function lines(poolId: string): Line[] {
  const byKey = new Map<string, Partial<Line>>();
  for (const r of snapshot.results) {
    if (r.pool !== poolId) continue;
    const key = [r.collateral.sac, r.debt.sac, r.scenario].join('|');
    const l = byKey.get(key) ?? { key };
    if (r.guardTarget === 'self') l.today = r; else l.anchored = r;
    byKey.set(key, l);
  }
  return [...byKey.values()]
    .filter((l): l is Omit<Line, 'check'> => !!l.today && !!l.anchored)
    .map(l => ({ ...l, check: deviationCheck(l.today) }));
}

// Blend pool status codes (blend-contracts-v2 pool/src/pool/status.rs); above 1 disables borrowing.
const STATUS: Record<number, string> = {
  0: 'Active (admin)', 1: 'Active', 2: 'On ice (admin)', 3: 'On ice', 4: 'Frozen (admin)', 5: 'Frozen', 6: 'Setup',
};
export const poolStatus = (s: number | null) => s == null ? 'Status unknown'
  : `${STATUS[s] ?? `Status ${s}`}${s > 1 ? ': borrowing disabled' : ''}`;

/** Templar Precept pools (Q11) carry the version "precept …"; everything else is Blend. */
export const isTemplar = (p: Pool) => p.version.startsWith('precept');
export const protocolLabel = (p: Pool) => isTemplar(p) ? `Templar Precept ${p.version.replace('precept ', '')}` : `Blend ${p.version}`;

export function poolName(p: Pool): string {
  // Templar pools pair one asset with USDC: name them by that asset, as Templar's registry does.
  if (isTemplar(p)) return `Templar ${p.reserves.filter(r => r !== 'USDC').join(', ') || 'pool'} / USDC`;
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
