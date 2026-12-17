// Plain-text report of a scan, and snapshot JSON round-tripping.

import { liveFindings, type Snapshot, type ResultRow } from './scanall.ts';
import { POOL_STATUS, USDC } from './known.ts';

export const usd = (x: number | null | undefined) =>
  x === null || x === undefined ? '—' : x === Infinity ? 'unbounded' : '$' + Math.round(x).toLocaleString('en-US');

/** Inverse of toJson: "unbounded" back to Infinity. */
export const fromJson = (json: string): Snapshot =>
  JSON.parse(json, (_k, v) => (v === 'unbounded' ? Infinity : v));

const pad = (s: string, n: number) => (s.length >= n ? s + ' ' : s + ' '.repeat(n - s.length));

function poolName(p: Snapshot['pools'][number]) {
  const seed = p.foundVia.find(v => v.startsWith('seed '));
  return seed ? seed.slice(5).split(' ')[0] : p.foundVia[0];
}

/** One line per (collateral, scenario), against USDC debt when the pool lends USDC. */
function line(rows: ResultRow[]): string {
  const self = rows.find(r => r.guardTarget === 'self') ?? rows[0];
  const anch = rows.find(r => r.guardTarget === 'anchored');
  const label = self.scenario === 'what-if' ? `WHAT-IF c=${self.cFactor}` : `actual c=${self.cFactor}`;
  const head = `  ${pad(self.collateral.code, 8)}${pad(label, 17)}vs ${pad(self.debt.code, 6)}`;
  if (self.status === 'not-applicable') {
    return head + pad('n/a (oracle not SDEX-priced)', 44) + `safe (bids only): ${usd(self.safeUsd)}`;
  }
  const flag = (r?: ResultRow) => r ? r.tier + (r.status === 'inconclusive' ? '?' : '') : '—';
  const tiers = `guard vs prev window: ${pad(flag(self), 9)}anchored: ${pad(flag(anch), 9)}`;
  const cost = self.extractableUsd ? `  [${usd(self.costUsd)} moves ${usd(self.extractableUsd)}]` : '';
  return head + pad(tiers, 44) + `safe: ${usd(self.safeUsd)} / ${usd(anch?.safeUsd)} (${(anch ?? self).binding})` + cost;
}

export function formatReport(snap: Snapshot): string {
  const out: string[] = [];
  out.push(`MAPTLE scan — ledger ${snap.ledger}, ${snap.ledgerClosedAt ? `closed ${snap.ledgerClosedAt}` : snap.generatedAt}`);
  out.push(`Pools found: ${snap.pools.length} (backstop reward zones + Blend's published list, each verified by its factory)`);
  out.push('');

  for (const p of snap.pools) {
    const status = p.status === null ? '?' : `${p.status} (${POOL_STATUS[p.status] ?? 'unknown'})`;
    out.push(`${poolName(p)}  ${p.id}  ${p.version}  status ${status}`);
    const mine = snap.results.filter(r => r.pool === p.id);
    const groups = new Map<string, ResultRow[]>();
    for (const r of mine) {
      const k = `${r.collateral.sac}|${r.scenario}`;
      if (!groups.has(k)) groups.set(k, []);
      groups.get(k)!.push(r);
    }
    for (const rows of groups.values()) {
      const usdcDebt = rows.filter(r => r.debt.code === USDC.code && r.debt.issuer === USDC.issuer);
      const pick = usdcDebt.length ? usdcDebt : rows.filter(r => r.debt.sac === rows[0].debt.sac);
      out.push(line(pick));
    }
    for (const s of snap.skipped.filter(s => s.pool === p.id)) out.push(`  ${pad(s.collateral, 8)}skipped: ${s.reason}`);
    out.push('');
  }

  out.push('Notes:');
  out.push('  - "safe" = most collateral the pool can accept: under a guard compared to the previous window / anchored to an independent price.');
  out.push('    Deployed wrappers compare with the previous window (verified from source, MAPTLE.md §12 Q7); the anchored column is a hypothetical fix.');
  out.push('  - WHAT-IF rows are hypothetical: the pool does not list the asset at that factor today.');
  out.push('  - Full assumptions and sources (contract IDs, ledgers, Horizon URLs) for every row are in the snapshot JSON.');
  out.push('  - Other debt assets per pair are in the JSON; this table shows USDC debt where the pool lends it.');
  out.push('');

  const findings = liveFindings(snap);
  if (findings.length) {
    out.push(`!! RESPONSIBLE DISCLOSURE: ${findings.length} live configuration(s) score CRITICAL or HIGH.`);
    out.push('!! Verify the inputs by hand, then contact the pool operator privately (MAPTLE.md §14).');
    out.push('!! Do not publish the pool, the numbers or this output. The snapshot was not written.');
  } else {
    out.push('No live configuration scores CRITICAL or HIGH.');
  }
  return out.join('\n');
}
