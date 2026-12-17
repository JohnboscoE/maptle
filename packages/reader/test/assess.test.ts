import { test } from 'node:test';
import assert from 'node:assert/strict';
import { assessReserve, type AssessInput } from '../src/assess.ts';
import type { Pool, PoolReserve } from '../src/pool.ts';

const COL = 'CBLV4ATSIWU67CFSQU2NVRKINQIKUZ2ODSZBUJTJ43VJVRSBTZYOPNUR';
const DEBT = 'CCW67TSZV3SSS2HXMBQ5JFGCKJNXKZM7UQUWUZPUTHXSTZLEO7SJMI75';

const res = (asset: string, code: string, over: Partial<PoolReserve>): PoolReserve => ({
  asset, classic: { code, issuer: 'G' + 'A'.repeat(55) }, decimals: 7, enabled: true,
  cFactor: 0, lFactor: 0.95, maxUtil: 0.9, supplyCap: 250_036.68, supplied: 36.68, borrowed: 0, available: 0, ...over,
});

const pool: Pool = {
  id: 'CCCCIQSDILITHMM7PBSLVDT5MISSY7R26MNZXCX4H7J5JQ5FPIYOGYFS', ledger: 66035090,
  config: { oracle: 'CD74A3C54EKUVEGUC6WNTUPOTHB624WFKXN3IYTFJGX3EHXDXHCYMXXR', status: 3, backstopRate: 0.2, maxPositions: 6, minCollateral: 0n },
  reserves: [res(COL, 'USTRY', {}), res(DEBT, 'USDC', { available: 14806.3 })],
};

const base: AssessInput = {
  pool, collateral: COL, debt: DEBT,
  book: { asks: [{ price: 1.09, amount: 100 }], bids: [{ price: 1.08, amount: 100 }], droppedZeroPrice: 0 },
  bookUrl: 'https://horizon.stellar.org/order_book?x',
  fairPrice: { price: 1.0817, timestamp: 1797465600, decimals: 14, ledger: 66035092, oracle: 'CALI2BYU2JE6WVRUFYTS6MSBNEHGJ35P4AVCZYF3B6QOE3QKOB2PLE6M' },
  wrapper: { id: 'CD74A3C54EKUVEGUC6WNTUPOTHB624WFKXN3IYTFJGX3EHXDXHCYMXXR', ledger: 66035091, wasmHash: '8cf4',
    base: null, decimals: 7, maxAgeSeconds: 900, oracles: [],
    assets: new Map([[COL, { maxDev: 0.10, oracleIndex: 0, source: null }]]) },
};

test('model input takes factors from the pool, liquidity from the debt reserve', () => {
  const a = assessReserve(base);
  assert.equal(a.risk.collateralFactor, 0);
  assert.equal(a.risk.liabilityFactor, 0.95);
  assert.equal(a.risk.availableLiquidity, 14806.3);
  assert.ok(Math.abs(a.risk.supplyCapRemaining - 250_000) < 1e-9);
  assert.equal(a.risk.fairPrice, 1.0817);
  assert.equal(a.risk.asks.length, 1);
});

test('the wrapper max_dev becomes a guard; its comparison target is an assumption (Q7)', () => {
  const a = assessReserve(base);
  assert.deepEqual(a.risk.guard, { kind: 'self', maxDev: 0.10, windows: 1 });
  assert.ok(a.assumptions.some(s => /Q7/.test(s)));
  const anchored = assessReserve({ ...base, guardTarget: 'anchored' });
  assert.deepEqual(anchored.risk.guard, { kind: 'anchored', maxDev: 0.10 });
});

test('max_dev 0 or an asset missing from the wrapper means no guard', () => {
  const none = { ...base, wrapper: { ...base.wrapper, assets: new Map() } };
  assert.deepEqual(assessReserve(none).risk.guard, { kind: 'none' });
});

test('a what-if collateral factor is applied and labelled, never silent', () => {
  const a = assessReserve({ ...base, whatIfCFactor: 0.9 });
  assert.equal(a.risk.collateralFactor, 0.9);
  assert.equal(a.whatIf, true);
  assert.ok(a.assumptions.some(s => /WHAT-IF/.test(s) && /0\.9/.test(s)));
  assert.equal(assessReserve(base).whatIf, false);
});

test('every input carries its source: contracts, ledgers, Horizon URL', () => {
  const p = assessReserve(base).provenance;
  assert.equal(p.pool, pool.id);
  assert.equal(p.poolLedger, 66035090);
  assert.equal(p.oracleWrapper, base.wrapper.id);
  assert.equal(p.fairPriceOracle, base.fairPrice.oracle);
  assert.equal(p.orderBook, base.bookUrl);
  assert.equal(p.collateral.code, 'USTRY');
});

test('stated defaults are listed as assumptions: USD quote, fair price source, N, empty windows', () => {
  const s = assessReserve(base).assumptions.join('\n');
  assert.match(s, /quote asset = \$1/);
  assert.match(s, /fair price/i);
  assert.match(s, /N = 1/);
  assert.match(s, /empty windows/i);
});

test('unknown reserve addresses are an error, not a silent zero', () => {
  assert.throws(() => assessReserve({ ...base, debt: 'CNOPE' }), /not a reserve of pool/);
});
