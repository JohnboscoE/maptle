// Assembles the model's input for one (pool, collateral, debt) triple from chain
// reads, with every source recorded and every unverified input listed as an assumption.
// Pure: all reads happen before this is called.

import type { ReserveRisk, Guard } from '../../model/cost-model.ts';
import type { Pool, PoolReserve } from './pool.ts';
import type { Book } from './orderbook.ts';
import type { OraclePrice, OracleWrapperRead } from './oracle.ts';
import type { ClassicAsset } from './asset.ts';

export interface AssessInput {
  pool: Pool;
  collateral: string;                    // SAC address of the collateral reserve
  debt: string;                          // SAC address of the borrowed reserve
  book: Book;                            // collateral priced in USD
  bookUrl: string;
  fairPrice: OraclePrice;
  wrapper: OracleWrapperRead;
  guardTarget?: 'self' | 'anchored';     // what max_dev compares against — unverified (Q7), default 'self'
  emptyWindowsRepeat?: boolean;          // unverified (Q6), default true
  periodsAveraged?: number;              // default 1
  quoteUsd?: number;                     // USD price of the book's quote asset, default 1 (USDC assumed $1)
  whatIfCFactor?: number;                // hypothetical collateral factor; output is labelled WHAT-IF
}

export interface Provenance {
  pool: string; poolLedger: number;
  collateral: ClassicAsset & { sac: string };
  debt: ClassicAsset & { sac: string };
  oracleWrapper: string; oracleWrapperLedger: number; oracleWrapperWasm: string | null;
  fairPriceOracle: string; fairPriceLedger: number; fairPriceTimestamp: number;
  orderBook: string;
}

export interface Assessment { risk: ReserveRisk; provenance: Provenance; assumptions: string[]; whatIf: boolean }

function reserveOf(pool: Pool, sac: string): PoolReserve {
  const r = pool.reserves.find(x => x.asset === sac);
  if (!r) throw new Error(`${sac} is not a reserve of pool ${pool.id}`);
  return r;
}

export function assessReserve(input: AssessInput): Assessment {
  const col = reserveOf(input.pool, input.collateral);
  const debt = reserveOf(input.pool, input.debt);
  const guardTarget = input.guardTarget ?? 'self';
  const emptyWindowsRepeat = input.emptyWindowsRepeat ?? true;
  const periodsAveraged = input.periodsAveraged ?? 1;
  const quoteUsd = input.quoteUsd ?? 1;
  const whatIf = input.whatIfCFactor !== undefined;

  const maxDev = input.wrapper.assets.get(input.collateral)?.maxDev ?? 0;
  const guard: Guard = maxDev <= 0 ? { kind: 'none' }
    : guardTarget === 'anchored' ? { kind: 'anchored', maxDev } : { kind: 'self', maxDev, windows: 1 };

  const assumptions = [
    `quote asset = $${quoteUsd} (book and debt liquidity converted at this price)`,
    `fair price = oracle ${input.fairPrice.oracle} lastprice, not issuer NAV or an independent feed (Q10)`,
    maxDev > 0
      ? `wrapper max_dev ${maxDev * 100}% treated as ${guardTarget === 'anchored' ? 'anchored to an independent price' : 'compared to the previous window'} — unverified (Q7)`
      : `no max_dev for this asset in the wrapper: treated as no guard`,
    `N = ${periodsAveraged} oracle period(s) averaged`,
    `empty windows ${emptyWindowsRepeat ? 'repeat' : 'do not repeat'} the last price — unverified (Q6)`,
  ];
  if (whatIf) assumptions.unshift(`WHAT-IF: collateral factor ${input.whatIfCFactor} instead of the pool's ${col.cFactor}`);

  const risk: ReserveRisk = {
    fairPrice: input.fairPrice.price,
    asks: input.book.asks,
    bids: input.book.bids,
    collateralFactor: whatIf ? input.whatIfCFactor! : col.cFactor,
    liabilityFactor: debt.lFactor,
    availableLiquidity: debt.available * quoteUsd,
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
    fairPriceOracle: input.fairPrice.oracle, fairPriceLedger: input.fairPrice.ledger, fairPriceTimestamp: input.fairPrice.timestamp,
    orderBook: input.bookUrl,
  };

  return { risk, provenance, assumptions, whatIf };
}
