// Snapshot rows → MAPTLE risk registry entries (packages/registry, MAPTLE.md §10).
// Pure: no network. The contract's types are mirrored here; keep them in step with
// packages/registry/src/lib.rs.
//
// One entry per (pool, collateral, debt, scenario), merging the row under the deployed
// guard ('self': compared with the previous window) and the row under the anchored fix.
// USD amounts and fractions become i128 with 7 decimals; 'unbounded' and null stay distinct.

import { xdr, Address, nativeToScVal } from '@stellar/stellar-sdk';

export type Tier = 'NotApplicable' | 'Ok' | 'Watch' | 'High' | 'Critical';
export type Binding = 'Manipulation' | 'Liquidation' | 'NotCollateral';
export type Bound = { unbounded: true } | { value: bigint };
export type Cap = Bound | { notApplicable: true };
export interface Guarded { tier: Tier; safeUsd: Bound; binding: Binding; maxSafeLiquidity: bigint | null }
export interface RegistryKey { pool: string; collateral: string; debt: string; scenario: 'Actual' | 'WhatIf' }
export interface RegistryRisk {
  cFactor: bigint; sdexPriced: boolean; deployed: Guarded; anchored: Guarded; safeAnchoredCap: Cap;
}
export interface RegistryEntry { key: RegistryKey; risk: RegistryRisk }

const SCALE = 1e7;
export const fixed7 = (x: number): bigint => {
  if (!Number.isFinite(x)) throw new Error(`not a finite number: ${x}`);
  return BigInt(Math.round(x * SCALE));
};

const TIERS: Record<string, Tier> = { 'n/a': 'NotApplicable', OK: 'Ok', WATCH: 'Watch', HIGH: 'High', CRITICAL: 'Critical' };
const BINDINGS: Record<string, Binding> = { manipulation: 'Manipulation', liquidation: 'Liquidation', 'not-collateral': 'NotCollateral' };

const bound = (v: unknown): Bound =>
  v === 'unbounded' || v === Infinity ? { unbounded: true } : { value: fixed7(v as number) };

function guarded(row: any): Guarded {
  const tier = TIERS[row.tier], binding = BINDINGS[row.binding];
  if (!tier) throw new Error(`unknown tier ${row.tier}`);
  if (!binding) throw new Error(`unknown binding ${row.binding}`);
  return {
    tier, binding, safeUsd: bound(row.safeUsd),
    maxSafeLiquidity: row.maxSafeLiquidity == null ? null : fixed7(row.maxSafeLiquidity),
  };
}

/** Rows of a parsed snapshot file (as published: 'unbounded' strings, nulls) → entries. */
export function registryEntries(snap: any): RegistryEntry[] {
  const groups = new Map<string, any[]>();
  for (const r of snap.results) {
    const k = [r.pool, r.collateral.sac, r.debt.sac, r.scenario].join('|');
    groups.set(k, [...(groups.get(k) ?? []), r]);
  }
  return [...groups.values()].map(rows => {
    const self = rows.find(r => r.guardTarget === 'self'), anch = rows.find(r => r.guardTarget === 'anchored');
    if (!self || !anch || rows.length !== 2) throw new Error(`expected one self and one anchored row for ${rows[0].pool} ${rows[0].collateral.code}/${rows[0].debt.code}`);
    return {
      key: { pool: self.pool, collateral: self.collateral.sac, debt: self.debt.sac, scenario: self.scenario === 'actual' ? 'Actual' : 'WhatIf' },
      risk: {
        cFactor: fixed7(self.cFactor), sdexPriced: self.priceSource === 'sdex',
        deployed: guarded(self), anchored: guarded(anch),
        safeAnchoredCap: self.safeAnchoredCap == null ? { notApplicable: true } : bound(self.safeAnchoredCap),
      },
    };
  });
}

// ---------------------------------------------------------------- ScVal encoding
// #[contracttype] structs are maps keyed by field-name symbols in sorted order; enums are
// vecs [Symbol(variant), ...values]; Option is void or the value.

const sym = (s: string) => xdr.ScVal.scvSymbol(s);
const variant = (name: string, ...vals: xdr.ScVal[]) => xdr.ScVal.scvVec([sym(name), ...vals]);
const i128 = (v: bigint) => nativeToScVal(v, { type: 'i128' });
const opt = (v: xdr.ScVal | null) => v ?? xdr.ScVal.scvVoid();
const struct = (fields: Record<string, xdr.ScVal>) => xdr.ScVal.scvMap(
  Object.keys(fields).sort().map(k => new xdr.ScMapEntry({ key: sym(k), val: fields[k] })));
const boundVal = (b: Cap) => 'notApplicable' in b ? variant('NotApplicable')
  : 'unbounded' in b ? variant('Unbounded') : variant('Value', i128(b.value));

const guardedVal = (g: Guarded) => struct({
  tier: variant(g.tier), safe_usd: boundVal(g.safeUsd), binding: variant(g.binding),
  max_safe_liquidity: opt(g.maxSafeLiquidity == null ? null : i128(g.maxSafeLiquidity)),
});

export const keyVal = (k: RegistryKey) => struct({
  pool: new Address(k.pool).toScVal(), collateral: new Address(k.collateral).toScVal(),
  debt: new Address(k.debt).toScVal(), scenario: variant(k.scenario),
});

export const riskVal = (r: RegistryRisk) => struct({
  c_factor: i128(r.cFactor), sdex_priced: xdr.ScVal.scvBool(r.sdexPriced),
  deployed: guardedVal(r.deployed), anchored: guardedVal(r.anchored),
  safe_anchored_cap: boundVal(r.safeAnchoredCap),
});

export const entryVal = (e: RegistryEntry) => struct({ key: keyVal(e.key), risk: riskVal(e.risk) });
