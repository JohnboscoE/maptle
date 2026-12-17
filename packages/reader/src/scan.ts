// Orchestration: every read for one (pool, collateral, debt), then the model.

import { score, safeListing, type Score, type Listing } from '../../model/cost-model.ts';
import type { Chain, HorizonApi } from './source.ts';
import { readPool } from './pool.ts';
import { readOracleWrapper, reflectorPrice } from './oracle.ts';
import { decodeOrderBook } from './orderbook.ts';
import { orderBookPath } from './asset.ts';
import { assessReserve, type AssessInput, type Assessment } from './assess.ts';
import { REFLECTOR_STELLAR } from './known.ts';

export interface Target extends Pick<AssessInput, 'guardTarget' | 'emptyWindowsRepeat' | 'periodsAveraged' | 'quoteUsd' | 'whatIfCFactor'> {
  pool: string;
  collateral: string;   // SAC
  debt: string;         // SAC; the order book is collateral priced in this asset
  fairPriceOracle?: string;
}

export interface Result { assessment: Assessment; score: Score; listing: Listing }

export async function assessOne(chain: Chain, horizon: HorizonApi, t: Target): Promise<Result> {
  const pool = await readPool(chain, t.pool);
  const col = pool.reserves.find(r => r.asset === t.collateral);
  const debt = pool.reserves.find(r => r.asset === t.debt);
  if (!col || !debt) throw new Error(`collateral or debt is not a reserve of pool ${t.pool}`);

  const wrapper = await readOracleWrapper(chain, pool.config.oracle);
  const fairPrice = await reflectorPrice(chain, t.fairPriceOracle ?? REFLECTOR_STELLAR, t.collateral);
  const path = orderBookPath(col.classic, debt.classic);
  const { url, body } = await horizon.get(path);
  const book = decodeOrderBook(body, t.quoteUsd ?? 1);

  const assessment = assessReserve({
    pool, collateral: t.collateral, debt: t.debt, book, bookUrl: url, fairPrice, wrapper,
    guardTarget: t.guardTarget, emptyWindowsRepeat: t.emptyWindowsRepeat, periodsAveraged: t.periodsAveraged,
    quoteUsd: t.quoteUsd, whatIfCFactor: t.whatIfCFactor,
  });
  return { assessment, score: score(assessment.risk), listing: safeListing(assessment.risk) };
}
