// Scans every discovered pool: every (collateral, debt) pair, under both readings
// of the oracle guard: the deployed one (compared with the previous window, Q7) and
// an anchored guard as a hypothetical fix, plus a labelled what-if for disabled collateral.

import { score, safeListing, liquidationLimit, isNotCollateral, type Tier } from '../../model/cost-model.ts';
import { scValToNative } from '@stellar/stellar-sdk';
import type { Chain, HorizonApi } from './source.ts';
import { discoverPools, readPool, type Pool, type DiscoveredPool, type DiscoverySources } from './pool.ts';
import {
  readOracleWrapper, readTemplarAdapter, readWasmHash, reflectorPrice, chooseFairPrice,
  type OraclePrice, type OracleWrapperRead, type TemplarAdapterRead, type FairPrice,
} from './oracle.ts';
import { readBook, type BookRead } from './book.ts';
import { assessReserve, type Provenance, type PriceSource } from './assess.ts';
import { BLEND, TEMPLAR, REFLECTOR_STELLAR, REDSTONE_SEP40, ISSUER_SOURCED_ON_REDSTONE, USDC } from './known.ts';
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

export interface ScanOptions {
  whatIfCFactor?: number; maxPages?: number;
  /** Fallback fair-price oracle for Blend pools when RedStone has no fresh price (default Reflector). */
  fairPriceOracle?: string;
  /** Where pools are discovered. Default: Blend and Templar Precept. */
  sources?: DiscoverySources[];
}

const sameAsset = (a: ClassicAsset, b: ClassicAsset) => !a.soroban && !b.soroban && a.code === b.code && a.issuer === b.issuer;

type PoolOracle = OracleWrapperRead | TemplarAdapterRead;

// Chain: SAC of USDC (Circle issuer), a reserve of every pool scanned (MAPTLE.md §6).
const USDC_SAC = 'CCW67TSZV3SSS2HXMBQ5JFGCKJNXKZM7UQUWUZPUTHXSTZLEO7SJMI75';

export async function scanAll(chain: Chain, horizon: HorizonApi, opts: ScanOptions = {}): Promise<Snapshot> {
  const { whatIfCFactor = 0.9, maxPages = 50, fairPriceOracle = REFLECTOR_STELLAR, sources = [BLEND, TEMPLAR] } = opts;
  const snap: Snapshot = { generatedAt: new Date().toISOString(), ledger: 0, pools: [], results: [], skipped: [] };

  const discovered: DiscoveredPool[] = [];
  for (const src of sources) discovered.push(...await discoverPools(chain, src));
  const pools: { d: DiscoveredPool; pool: Pool; wrapper: PoolOracle | null }[] = [];
  const wrappers = new Map<string, PoolOracle | null>();
  for (const d of discovered) {
    const pool = await readPool(chain, d.id);
    if (!wrappers.has(pool.config.oracle)) {
      // A Blend oracle wrapper, or else a Templar Precept oracle adapter; null if neither.
      const reserves = pool.reserves.map(r => r.asset);
      wrappers.set(pool.config.oracle, await readOracleWrapper(chain, pool.config.oracle)
        .catch(() => readTemplarAdapter(chain, pool.config.oracle, reserves)).catch(() => null));
    }
    pools.push({ d, pool, wrapper: wrappers.get(pool.config.oracle)! });
    snap.pools.push({ ...d, status: pool.config.status, oracle: pool.config.oracle, reserves: pool.reserves.map(r => r.classic.code) });
    snap.ledger = Math.max(snap.ledger, pool.ledger);
  }

  // Chain time, for the age of RedStone prices: the newest ledger's close time from Horizon (never
  // the local clock). Missing in recordings made before Q10: ages are then marked unchecked.
  const latest = await horizon.get('/ledgers?order=desc&limit=1').catch(() => null);
  const closedAt = latest?.body?._embedded?.records?.[0]?.closed_at;
  const now = closedAt ? Math.floor(Date.parse(closedAt) / 1000) : null;
  // Q6: which Reflector build prices SDEX assets. Unknown (or unreadable) keeps the conservative default.
  const reflectorWasm = await readWasmHash(chain, REFLECTOR_STELLAR).catch(() => null);

  const raw = new Map<string, OraclePrice | null>();
  const read = async (oracle: string, sac: string) => {
    const k = `${oracle}:${sac}`;
    if (!raw.has(k)) raw.set(k, await reflectorPrice(chain, oracle, sac).catch(() => null));
    return raw.get(k)!;
  };
  // RedStone's resolution (12 h heartbeat) plus an hour; under its own 30 h cut-off.
  const rsResolution = await chain.call(REDSTONE_SEP40, 'resolution').then(r => Number(scValToNative(r.retval))).catch(() => 43200);   // 43200 s: read on chain 2026-12-18
  const maxAgeSecs = rsResolution + 3600;
  /** P for an asset in USDC: RedStone first; fallback = the pool's own oracle (Templar) or Reflector (Blend). */
  const fairOf = async (sac: string, oracle: PoolOracle): Promise<FairPrice | null> => {
    const templar = 'runtime' in oracle;
    const fbOracle = templar ? oracle.id : fairPriceOracle;
    return chooseFairPrice({
      redstone: await read(REDSTONE_SEP40, sac), usdcUsd: await read(REDSTONE_SEP40, USDC_SAC),
      fallback: await read(fbOracle, sac),
      fallbackBase: templar ? 'USD' : 'USDC',
      fallbackLabel: templar ? `the pool's own oracle adapter ${fbOracle.slice(0, 6)}…` : `Reflector ${fbOracle.slice(0, 6)}… (the oracle being assessed)`,
      now, maxAgeSecs, issuer: ISSUER_SOURCED_ON_REDSTONE.get(sac),
    });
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
      if (!wrapper) { skip(`pool oracle ${pool.config.oracle} is neither a Blend oracle wrapper nor a Templar oracle adapter`); continue; }
      if (!wrapper.assets.has(col.asset)) {
        skip(`collateral is not priced by the pool's oracle ${wrapper.id}: the pool cannot value it`); continue;
      }
      if (col.classic.soroban) {
        skip(`custom Soroban token ${col.asset}, not a Stellar asset: it has no SDEX order book, so neither manipulation cost nor liquidation depth is measured`); continue;
      }
      const fair = await fairOf(col.asset, wrapper);
      if (!fair) { skip(`no fair price for ${col.asset} from RedStone or the fallback oracle`); continue; }
      const book = await bookOf(col.classic);

      for (const debt of pool.reserves) {
        if (debt.asset === col.asset || debt.lFactor <= 0 || debt.available <= 0) continue;
        // Debt value in USDC, the same unit as P; USDC itself is the unit.
        const debtUsd = sameAsset(debt.classic, USDC) ? 1 : (await fairOf(debt.asset, wrapper))?.price;
        if (debtUsd === undefined) { skip(`no price for debt ${debt.classic.code}`, debt.classic.code); continue; }

        const scenarios: { scenario: 'actual' | 'what-if'; c?: number }[] = [{ scenario: 'actual' }];
        if (col.cFactor === 0) scenarios.push({ scenario: 'what-if', c: whatIfCFactor });
        for (const s of scenarios) for (const guardTarget of ['self', 'anchored'] as const) {
          const a = assessReserve({ pool, collateral: col.asset, debt: debt.asset, book: book.book, bookUrl: book.url,
            fairPrice: fair, wrapper, guardTarget, debtUsd, whatIfCFactor: s.c, reflectorWasm });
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
