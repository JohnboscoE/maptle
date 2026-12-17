// Scans every discovered pool: every (collateral, debt) pair, under both readings
// of the oracle guard: the deployed one (compared with the previous window, Q7) and
// an anchored guard as a hypothetical fix, plus a labelled what-if for disabled collateral.

import { score, safeListing, liquidationLimit, isNotCollateral, type Tier } from '../../model/cost-model.ts';
import type { Chain, HorizonApi } from './source.ts';
import { discoverPools, readPool, type Pool, type DiscoveredPool } from './pool.ts';
import { readOracleWrapper, reflectorPrice, type OraclePrice, type OracleWrapperRead } from './oracle.ts';
import { readBook, type BookRead } from './book.ts';
import { assessReserve, type Provenance, type PriceSource } from './assess.ts';
import { BLEND, REFLECTOR_STELLAR, USDC } from './known.ts';
import type { ClassicAsset } from './asset.ts';

export type Status = 'ok' | 'inconclusive' | 'not-applicable';

/**
 * not-applicable: the pool's oracle does not price this asset from SDEX, so SDEX
 *   order-book manipulation says nothing about it.
 * inconclusive: a profitable attack on an incomplete ask ladder may be depth we never read.
 */
export const resultStatus = (tier: Tier, asksComplete: boolean, source: PriceSource): Status =>
  source !== 'sdex' ? 'not-applicable'
    : !asksComplete && (tier === 'CRITICAL' || tier === 'HIGH') ? 'inconclusive' : 'ok';

/**
 * Responsible-disclosure gate (AGENTS.md rule 7, MAPTLE.md §14): actual, live
 * configurations scoring CRITICAL or HIGH. Inconclusive ones count too.
 * If this is non-empty, nothing from the scan may be published.
 */
export const liveFindings = (snap: Pick<Snapshot, 'results'>) =>
  snap.results.filter(r => r.scenario === 'actual' && r.status !== 'not-applicable' && (r.tier === 'CRITICAL' || r.tier === 'HIGH'));

type Named = ClassicAsset & { sac: string };

export interface ResultRow {
  pool: string; poolVersion: string; poolStatus: number;
  collateral: Named; debt: Named;
  scenario: 'actual' | 'what-if'; cFactor: number; guardTarget: 'self' | 'anchored';
  priceSource: PriceSource; borrowingEnabled: boolean;
  tier: Tier | 'n/a'; status: Status;
  costUsd: number | null; extractableUsd: number | null; bestK: number | null; safeAnchoredCap: number | null;
  safeUnits: number; safeUsd: number; binding: string; maxSafeLiquidity: number | null;
  depthComplete: { asks: boolean; bids: boolean }; askLevels: number; bidLevels: number;
  assumptions: string[]; provenance: Provenance;
}

export interface Snapshot {
  generatedAt: string; ledger: number;
  /** Close time of `ledger`, from Horizon: the network's clock. generatedAt is the local machine's. */
  ledgerClosedAt?: string;
  pools: (DiscoveredPool & { status: number | null; oracle: string | null; reserves: string[] })[];
  results: ResultRow[];
  skipped: { pool: string; collateral: string; debt?: string; reason: string }[];
}

export interface ScanOptions { whatIfCFactor?: number; maxPages?: number; fairPriceOracle?: string }

const sameAsset = (a: ClassicAsset, b: ClassicAsset) => a.code === b.code && a.issuer === b.issuer;

export async function scanAll(chain: Chain, horizon: HorizonApi, opts: ScanOptions = {}): Promise<Snapshot> {
  const { whatIfCFactor = 0.9, maxPages = 50, fairPriceOracle = REFLECTOR_STELLAR } = opts;
  const snap: Snapshot = { generatedAt: new Date().toISOString(), ledger: 0, pools: [], results: [], skipped: [] };

  const discovered = await discoverPools(chain, BLEND);
  const pools: { d: DiscoveredPool; pool: Pool; wrapper: OracleWrapperRead | null }[] = [];
  const wrappers = new Map<string, OracleWrapperRead | null>();
  for (const d of discovered) {
    const pool = await readPool(chain, d.id);
    if (!wrappers.has(pool.config.oracle)) {
      wrappers.set(pool.config.oracle, await readOracleWrapper(chain, pool.config.oracle).catch(() => null));
    }
    pools.push({ d, pool, wrapper: wrappers.get(pool.config.oracle)! });
    snap.pools.push({ ...d, status: pool.config.status, oracle: pool.config.oracle, reserves: pool.reserves.map(r => r.classic.code) });
    snap.ledger = Math.max(snap.ledger, pool.ledger);
  }

  const prices = new Map<string, OraclePrice | null>();
  const priceOf = async (sac: string) => {
    if (!prices.has(sac)) prices.set(sac, await reflectorPrice(chain, fairPriceOracle, sac).catch(() => null));
    return prices.get(sac)!;
  };
  const books = new Map<string, BookRead>();
  const bookOf = async (a: ClassicAsset) => {
    const k = `${a.code}:${a.issuer}`;
    if (!books.has(k)) books.set(k, await readBook(horizon, a, USDC, { maxPages }));
    return books.get(k)!;
  };

  for (const { d, pool, wrapper } of pools) {
    for (const col of pool.reserves) {
      const skip = (reason: string, debt?: string) => snap.skipped.push({ pool: pool.id, collateral: col.classic.code, debt, reason });
      if (sameAsset(col.classic, USDC)) { skip('quote asset of every order book (USDC); not scored as collateral'); continue; }
      if (!wrapper) { skip(`pool oracle ${pool.config.oracle} is not a readable Blend oracle wrapper`); continue; }
      if (!wrapper.assets.has(col.asset)) {
        skip(`collateral is not priced by the pool's oracle ${wrapper.id}: the pool cannot value it`); continue;
      }
      const fair = await priceOf(col.asset);
      if (!fair) { skip(`no ${fairPriceOracle} price for ${col.asset}`); continue; }
      const book = await bookOf(col.classic);

      for (const debt of pool.reserves) {
        if (debt.asset === col.asset || debt.lFactor <= 0 || debt.available <= 0) continue;
        const debtUsd = sameAsset(debt.classic, USDC) ? 1 : (await priceOf(debt.asset))?.price;
        if (debtUsd === undefined) { skip(`no USD price for debt ${debt.classic.code}`, debt.classic.code); continue; }

        const scenarios: { scenario: 'actual' | 'what-if'; c?: number }[] = [{ scenario: 'actual' }];
        if (col.cFactor === 0) scenarios.push({ scenario: 'what-if', c: whatIfCFactor });
        for (const s of scenarios) for (const guardTarget of ['self', 'anchored'] as const) {
          const a = assessReserve({ pool, collateral: col.asset, debt: debt.asset, book: book.book, bookUrl: book.url,
            fairPrice: fair, wrapper, guardTarget, debtUsd, whatIfCFactor: s.c });
          const sc = score(a.risk), li = safeListing(a.risk);
          const sdex = a.priceSource === 'sdex';
          // Off-SDEX oracle: only the liquidation limit (bids) is meaningful.
          const liqUnits = isNotCollateral(a.risk) ? Infinity : liquidationLimit(a.risk);
          snap.results.push({
            pool: pool.id, poolVersion: d.version, poolStatus: pool.config.status,
            collateral: { ...col.classic, sac: col.asset }, debt: { ...debt.classic, sac: debt.asset },
            scenario: s.scenario, cFactor: a.risk.collateralFactor, guardTarget,
            priceSource: a.priceSource, borrowingEnabled: a.borrowingEnabled,
            tier: sdex ? sc.tier : 'n/a', status: resultStatus(sc.tier, book.complete.asks, a.priceSource),
            costUsd: sdex ? sc.best.cost : null, extractableUsd: sdex ? sc.best.extractable : null,
            bestK: sdex ? sc.best.k : null, safeAnchoredCap: sdex ? sc.safeAnchoredCap : null,
            safeUnits: sdex ? li.safeUnits : liqUnits, safeUsd: (sdex ? li.safeUnits : liqUnits) * a.risk.fairPrice,
            binding: sdex ? li.binding : isNotCollateral(a.risk) ? 'not-collateral' : 'liquidation',
            maxSafeLiquidity: sdex ? li.maxSafeLiquidity ?? null : null,
            depthComplete: book.complete, askLevels: book.book.asks.length, bidLevels: book.book.bids.length,
            assumptions: a.assumptions, provenance: a.provenance,
          });
        }
      }
    }
  }
  // A wrong local clock (seen: 3 h behind) must not date the scan. Missing in old recordings.
  const closed = await horizon.get(`/ledgers/${snap.ledger}`).catch(() => null);
  if (closed?.body?.closed_at) snap.ledgerClosedAt = closed.body.closed_at;
  return snap;
}

/** JSON with Infinity written as "unbounded" and bigint as a string (JSON.stringify would emit null or throw). */
export const toJson = (snap: Snapshot) => JSON.stringify(snap, (_k, v) =>
  v === Infinity ? 'unbounded' : typeof v === 'bigint' ? v.toString() : v, 1);
