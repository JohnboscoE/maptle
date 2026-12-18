// Assembles the model's input for one (pool, collateral, debt) triple from chain
// reads, with every source recorded and every unverified input listed as an assumption.
// Pure: all reads happen before this is called.

import type { ReserveRisk, Guard } from '../../model/cost-model.ts';
import type { Pool, PoolReserve } from './pool.ts';
import type { Book } from './orderbook.ts';
import type { OraclePrice, OracleWrapperRead, TemplarAdapterRead } from './oracle.ts';
import type { ClassicAsset } from './asset.ts';
import { SDEX_PRICED_ORACLES, KNOWN_OFFCHAIN_ORACLES, POOL_STATUS, VERIFIED_WRAPPERS, VERIFIED_REFLECTOR, TEMPLAR_ADAPTER_WASM, borrowingAllowed } from './known.ts';

export interface AssessInput {
  pool: Pool;
  collateral: string;                    // SAC address of the collateral reserve
  debt: string;                          // SAC address of the borrowed reserve
  book: Book;                            // collateral priced in USD
  bookUrl: string;
  /** P in USDC. `detail` (from chooseFairPrice) says where it came from; without it the old wording is used. */
  fairPrice: OraclePrice & { detail?: string };
  /** The pool's oracle: a Blend oracle wrapper, or (Templar Precept) the pool's oracle adapter. */
  wrapper: OracleWrapperRead | TemplarAdapterRead;
  /** Wasm hash of the Reflector contract behind an SDEX-priced asset; decides emptyWindowsRepeat (Q6). */
  reflectorWasm?: string | null;
  guardTarget?: 'self' | 'anchored';     // what max_dev compares against — unverified (Q7), default 'self'
  emptyWindowsRepeat?: boolean;          // overrides the Reflector build's behaviour (Q6); unknown build: true
  periodsAveraged?: number;              // default 1
  quoteUsd?: number;                     // USD price of the book's quote asset, default 1 (USDC assumed $1)
  debtUsd?: number;                      // USD price of the borrowed asset, default 1
  whatIfCFactor?: number;                // hypothetical collateral factor; output is labelled WHAT-IF
}

export interface Provenance {
  pool: string; poolLedger: number;
  collateral: ClassicAsset & { sac: string };
  debt: ClassicAsset & { sac: string };
  oracleWrapper: string; oracleWrapperLedger: number; oracleWrapperWasm: string | null;
  reflectorWasm?: string | null;
  fairPriceOracle: string; fairPriceLedger: number; fairPriceTimestamp: number;
  orderBook: string;
}

/**
 * Where the pool's oracle gets this asset's price:
 *   sdex     — Reflector's Stellar feed (VWAP of SDEX trades): the manipulation model applies
 *   external — an off-chain symbol (["Other", ...]): SDEX order books do not move it
 *   unknown  — a Stellar asset under an oracle not known to price from SDEX
 *   unpriced — the asset is not configured in the pool's oracle wrapper at all
 */
export type PriceSource = 'sdex' | 'external' | 'unknown' | 'unpriced';

export interface Assessment {
  risk: ReserveRisk; provenance: Provenance; assumptions: string[]; whatIf: boolean;
  priceSource: PriceSource; borrowingEnabled: boolean;
}

const isTemplar = (w: AssessInput['wrapper']): w is TemplarAdapterRead => 'runtime' in w;

function priceSourceOf(wrapper: AssessInput['wrapper'], sac: string): PriceSource {
  if (isTemplar(wrapper)) {
    // SDEX-priced if any source reads SDEX; external only if every source is a known off-chain oracle.
    const t = wrapper.assets.get(sac);
    if (!t || !t.sources.length) return 'unpriced';
    if (t.sources.some(x => SDEX_PRICED_ORACLES.has(x.oracle))) return 'sdex';
    return t.sources.every(x => KNOWN_OFFCHAIN_ORACLES.has(x.oracle)) ? 'external' : 'unknown';
  }
  const entry = wrapper.assets.get(sac);
  if (!entry) return 'unpriced';
  const kind = Array.isArray(entry.source) ? entry.source[0] : undefined;
  if (kind === 'Other') return 'external';
  const oracle = wrapper.oracles.find((_, i) => i === entry.oracleIndex)?.address;
  return kind === 'Stellar' && oracle && SDEX_PRICED_ORACLES.has(oracle) ? 'sdex' : 'unknown';
}

function templarLine(t: TemplarAdapterRead, sac: string): string {
  const a = t.assets.get(sac);
  const build = t.wasmHash === TEMPLAR_ADAPTER_WASM ? 'Precept v0.1.1 adapter, wasm matches Templar\'s registry' : `unknown adapter build ${t.wasmHash ?? '(none)'}`;
  const list = a ? a.sources.map(x => `${x.oracle.slice(0, 6)}… ${JSON.stringify(x.asset)}`).join(', ') : 'none';
  return `Templar oracle adapter ${t.id} (${build}), runtime ${t.runtime}: sources ${list}; min_sources ${a?.minSources ?? '?'}, max age ${a?.maxAgeSecs ?? '?'} s; no deviation check is modelled`;
}

function reserveOf(pool: Pool, sac: string): PoolReserve {
  const r = pool.reserves.find(x => x.asset === sac);
  if (!r) throw new Error(`${sac} is not a reserve of pool ${pool.id}`);
  return r;
}

export function assessReserve(input: AssessInput): Assessment {
  const col = reserveOf(input.pool, input.collateral);
  const debt = reserveOf(input.pool, input.debt);
  const guardTarget = input.guardTarget ?? 'self';
  const reflectorBuild = input.reflectorWasm ? VERIFIED_REFLECTOR[input.reflectorWasm] : undefined;
  const emptyWindowsRepeat = input.emptyWindowsRepeat ?? reflectorBuild?.emptyWindowsRepeat ?? true;
  const periodsAveraged = input.periodsAveraged ?? 1;
  const quoteUsd = input.quoteUsd ?? 1;
  const debtUsd = input.debtUsd ?? 1;
  const whatIf = input.whatIfCFactor !== undefined;

  const priceSource = priceSourceOf(input.wrapper, input.collateral);
  const status = input.pool.config.status;
  // A what-if asks "what if this pool listed the asset", which presumes it can lend.
  const borrowingEnabled = whatIf || borrowingAllowed(status);

  const templar = isTemplar(input.wrapper) ? input.wrapper : null;
  const maxDev = templar ? 0 : (input.wrapper as OracleWrapperRead).assets.get(input.collateral)?.maxDev ?? 0;
  const guard: Guard = maxDev <= 0 ? { kind: 'none' }
    // Deployed wrappers accept a price only if it agrees with the previous one, so a
    // manipulated price must hold for 2 consecutive windows (Q7, MAPTLE.md §12).
    : guardTarget === 'anchored' ? { kind: 'anchored', maxDev } : { kind: 'self', maxDev, windows: 2 };
  const build = input.wrapper.wasmHash ? VERIFIED_WRAPPERS[input.wrapper.wasmHash] : undefined;
  const unverified = `unverified wrapper build ${input.wrapper.wasmHash ?? '(no wasm hash)'} (Q7)`;

  const statusName = POOL_STATUS[status] ?? 'unknown';
  const assumptions = [
    `quote asset = $${quoteUsd} (order book converted at this price)`,
    `debt asset = $${debtUsd} (pool liquidity converted at this price)`,
    input.fairPrice.detail ? `fair price = ${input.fairPrice.detail}`
      : `fair price = oracle ${input.fairPrice.oracle} lastprice, not issuer NAV or an independent feed (Q10)`,
    priceSource === 'unpriced' ? `collateral is not priced by the pool's oracle ${input.wrapper.id}: the pool cannot value it`
      : priceSource === 'external' ? (templar
          ? `collateral is not priced from SDEX (every source of the pool's oracle is a known off-chain oracle): the SDEX manipulation model does not apply`
          : `collateral is not priced from SDEX (oracle uses an off-chain symbol): the SDEX manipulation model does not apply`)
      : priceSource === 'unknown' ? `price source of the pool's oracle for this asset is unknown: the SDEX manipulation model may not apply`
      : `collateral priced by Reflector from SDEX trades`,
    templar ? templarLine(templar, input.collateral)
    : maxDev <= 0
      ? `wrapper max_dev 0 read as no deviation check — ${build ? build.source + ', wasm verified' : unverified}`
      : guardTarget === 'anchored'
        ? `HYPOTHETICAL: guard anchored to an independent price at ±${maxDev * 100}% — no deployed wrapper has this check; shown as the fix`
        : build
          ? `wrapper max_dev ${maxDev * 100}% compares ${build.compares} — ${build.source}, wasm verified`
          : `wrapper max_dev ${maxDev * 100}% treated as comparing the latest price with the previous one — ${unverified}`,
  ];
  if (!templar) assumptions.push(
    `N = ${periodsAveraged} oracle period(s) averaged`,
    input.emptyWindowsRepeat !== undefined
      ? `empty windows ${emptyWindowsRepeat ? 'repeat' : 'do not repeat'} the last price — set by the caller (Q6)`
      : reflectorBuild
        ? `empty windows do${emptyWindowsRepeat ? '' : ' not'} repeat the last price (${reflectorBuild.source}, wasm verified): a manipulated price must appear in 2 rounds (Q6)`
        : `empty windows repeat the last price — unverified Reflector build ${input.reflectorWasm ?? '(not read)'}, assumed for safety (Q6)`,
  );
  if (!borrowingAllowed(status) && !whatIf) {
    assumptions.unshift(`pool status ${status} (${statusName}): borrowing disabled, so nothing is extractable today`);
  }
  if (whatIf) {
    assumptions.unshift(`WHAT-IF: collateral factor ${input.whatIfCFactor} instead of the pool's ${col.cFactor}` +
      (borrowingAllowed(status) ? '' : `; assumes borrowing re-enabled (pool is status ${status}, ${statusName})`));
  }

  const risk: ReserveRisk = {
    fairPrice: input.fairPrice.price,
    asks: input.book.asks,
    bids: input.book.bids,
    collateralFactor: whatIf ? input.whatIfCFactor! : col.cFactor,
    liabilityFactor: debt.lFactor,
    availableLiquidity: borrowingEnabled ? debt.available * debtUsd : 0,
    supplyCapRemaining: Math.max(0, col.supplyCap - col.supplied),
    periodsAveraged,
    guard,
    emptyWindowsRepeat,
  };

  const provenance: Provenance = {
    pool: input.pool.id, poolLedger: input.pool.ledger,
    collateral: { ...col.classic, sac: col.asset },
    debt: { ...debt.classic, sac: debt.asset },
    oracleWrapper: input.wrapper.id, oracleWrapperLedger: input.wrapper.ledger, oracleWrapperWasm: input.wrapper.wasmHash,
    ...(input.reflectorWasm !== undefined ? { reflectorWasm: input.reflectorWasm } : {}),
    fairPriceOracle: input.fairPrice.oracle, fairPriceLedger: input.fairPrice.ledger, fairPriceTimestamp: input.fairPrice.timestamp,
    orderBook: input.bookUrl,
  };

  return { risk, provenance, assumptions, whatIf, priceSource, borrowingEnabled };
}
