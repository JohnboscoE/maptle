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
  config: { oracle: 'CD74A3C54EKUVEGUC6WNTUPOTHB624WFKXN3IYTFJGX3EHXDXHCYMXXR', status: 0, backstopRate: 0.2, maxPositions: 6, minCollateral: 0n },
  reserves: [res(COL, 'USTRY', {}), res(DEBT, 'USDC', { available: 14806.3 })],
};

const base: AssessInput = {
  pool, collateral: COL, debt: DEBT,
  book: { asks: [{ price: 1.09, amount: 100 }], bids: [{ price: 1.08, amount: 100 }], droppedZeroPrice: 0 },
  bookUrl: 'https://horizon.stellar.org/order_book?x',
  fairPrice: { price: 1.0817, timestamp: 1797465600, decimals: 14, ledger: 66035092, oracle: 'CALI2BYU2JE6WVRUFYTS6MSBNEHGJ35P4AVCZYF3B6QOE3QKOB2PLE6M' },
  wrapper: { id: 'CD74A3C54EKUVEGUC6WNTUPOTHB624WFKXN3IYTFJGX3EHXDXHCYMXXR', ledger: 66035091, wasmHash: '8cf4',
    base: null, decimals: 7, maxAgeSeconds: 900,
    oracles: [{ address: 'CALI2BYU2JE6WVRUFYTS6MSBNEHGJ35P4AVCZYF3B6QOE3QKOB2PLE6M', decimals: 14, resolution: 300 }],
    assets: new Map([[COL, { maxDev: 0.10, oracleIndex: 0, source: ['Stellar', COL] }]]) },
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

// Q7, resolved 2026-12-17 from source: both deployed wrappers compare the latest
// Reflector price with the previous one. A manipulated price must hold for 2 windows.
const YB_WASM = '8cf43882ff2e6757bef1900973ab26efb1b42b832a640a320a9b881fa501cf76';
const BLEND_WASM = '41df04894bf2d8291492326f7a6ab9c90a90cc9828e31990ce8aeeab42680bfd';

test('the wrapper max_dev is a self-referential guard over two consecutive windows', () => {
  assert.deepEqual(assessReserve(base).risk.guard, { kind: 'self', maxDev: 0.10, windows: 2 });
});

test('a verified wrapper build names its source and what it compares', () => {
  const a = assessReserve({ ...base, wrapper: { ...base.wrapper, wasmHash: YB_WASM } });
  const s = a.assumptions.join('\n');
  assert.match(s, /yieldblox\/oracle-aggregator/);
  assert.match(s, /latest Reflector price with the previous one/);
  assert.doesNotMatch(s, /unverified \(Q7\)/);
  assert.match(assessReserve({ ...base, wrapper: { ...base.wrapper, wasmHash: BLEND_WASM } }).assumptions.join('\n'),
    /blend-capital\/oracle-aggregator/);
});

test('an unknown wrapper build keeps its guard semantics marked unverified', () => {
  assert.match(assessReserve(base).assumptions.join('\n'), /unverified wrapper build.*Q7/);
});

test('the anchored guard is a hypothetical fix, labelled as such', () => {
  const a = assessReserve({ ...base, guardTarget: 'anchored' });
  assert.deepEqual(a.risk.guard, { kind: 'anchored', maxDev: 0.10 });
  assert.match(a.assumptions.join('\n'), /HYPOTHETICAL: guard anchored to an independent price/);
});

test('max_dev 0 is read as no deviation check, and says so', () => {
  const zero = { ...base, wrapper: { ...base.wrapper, assets: new Map([[COL, { maxDev: 0, oracleIndex: 0, source: ['Stellar', COL] }]]) } };
  const a = assessReserve(zero);
  assert.deepEqual(a.risk.guard, { kind: 'none' });
  assert.match(a.assumptions.join('\n'), /max_dev 0 read as no deviation check/);
});

// ---------------------------------------------------------------- fix 1: where the oracle's price comes from

const withSource = (source: unknown, oracle = 'CALI2BYU2JE6WVRUFYTS6MSBNEHGJ35P4AVCZYF3B6QOE3QKOB2PLE6M') => ({
  ...base, wrapper: { ...base.wrapper, oracles: [{ address: oracle, decimals: 14, resolution: 300 }],
    assets: new Map([[COL, { maxDev: 0.2, oracleIndex: 0, source }]]) },
});

test('a Stellar asset under the Reflector Stellar feed is priced from SDEX trades', () => {
  assert.equal(assessReserve(base).priceSource, 'sdex');
});

test('an "Other" symbol (Reflector external feed) is not priced from SDEX', () => {
  const a = assessReserve(withSource(['Other', 'EURC'], 'CAFJZQWSED6YAWZU3GWRTOCNPPCGBN32L7QV43XX5LZLFTK6JLN34DLN'));
  assert.equal(a.priceSource, 'external');
  assert.match(a.assumptions.join('\n'), /not priced from SDEX/);
});

test('a Stellar asset under an oracle not known to price from SDEX is unknown, not assumed', () => {
  const a = assessReserve(withSource(['Stellar', COL], 'CAFJZQWSED6YAWZU3GWRTOCNPPCGBN32L7QV43XX5LZLFTK6JLN34DLN'));
  assert.equal(a.priceSource, 'unknown');
});

// ---------------------------------------------------------------- fix 2: asset the pool's oracle can't price

test('collateral missing from the pool oracle wrapper is unpriced, not unguarded', () => {
  const a = assessReserve({ ...base, wrapper: { ...base.wrapper, assets: new Map() } });
  assert.equal(a.priceSource, 'unpriced');
  assert.match(a.assumptions.join('\n'), /not priced by the pool's oracle/);
});

// ---------------------------------------------------------------- fix 3: pool status

const onIce: AssessInput = { ...base, pool: { ...pool, config: { ...pool.config, status: 3 } } };

test('a pool with status above 1 cannot lend: nothing is extractable today', () => {
  const a = assessReserve(onIce);
  assert.equal(a.borrowingEnabled, false);
  assert.equal(a.risk.availableLiquidity, 0);
  assert.match(a.assumptions.join('\n'), /status 3 \(On-Ice\): borrowing disabled/);
});

test('active statuses 0 and 1 lend normally', () => {
  assert.equal(assessReserve(base).borrowingEnabled, true);
  const one = { ...base, pool: { ...pool, config: { ...pool.config, status: 1 } } };
  assert.equal(assessReserve(one).risk.availableLiquidity, 14806.3);
});

test('a what-if on a frozen pool assumes borrowing is re-enabled, and says so', () => {
  const a = assessReserve({ ...onIce, whatIfCFactor: 0.9 });
  assert.equal(a.borrowingEnabled, true);
  assert.equal(a.risk.availableLiquidity, 14806.3);
  assert.match(a.assumptions.join('\n'), /WHAT-IF.*borrowing re-enabled/);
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

test('debt liquidity converts at the debt asset price, not the book quote price', () => {
  const a = assessReserve({ ...base, debtUsd: 0.25 });   // e.g. XLM borrowed at $0.25
  assert.ok(Math.abs(a.risk.availableLiquidity - 14806.3 * 0.25) < 1e-9);
  assert.match(a.assumptions.join('\n'), /debt asset = \$0\.25/);
});

test('unknown reserve addresses are an error, not a silent zero', () => {
  assert.throws(() => assessReserve({ ...base, debt: 'CNOPE' }), /not a reserve of pool/);
});
