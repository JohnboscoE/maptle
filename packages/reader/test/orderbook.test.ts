import { test } from 'node:test';
import assert from 'node:assert/strict';
import { decodeOrderBook, askLevelsFromOffers, bidLevelsFromOffers, isTruncated } from '../src/orderbook.ts';

// Levels copied from the live USTRY/USDC book, 2026-12-17 (subset).
// Horizon: asks.amount is in the base (selling) asset; bids.amount is in the counter (buying) asset.
const body = {
  asks: [
    { price: '1.0840820', amount: '4865.2939368' },
    { price: '106.7372828', amount: '1.1684309' },
    { price: '2147483647.0000000', amount: '0.0000004' },
  ],
  bids: [
    { price: '1.0835400', amount: '5245.9104109' },
    { price: '0.0000100', amount: '0.2500000' },
    { price: '0.0000000', amount: '0.0000002' },
  ],
};

test('asks keep their base-asset amount and price', () => {
  const b = decodeOrderBook(body);
  assert.deepEqual(b.asks[0], { price: 1.084082, amount: 4865.2939368 });
});

test('dust asks are kept: clearing them is a real (if tiny) cost', () => {
  const b = decodeOrderBook(body);
  assert.equal(b.asks.length, 3);
  assert.equal(b.asks[2].price, 2147483647);
});

test('bid amounts convert from quote to base units', () => {
  const b = decodeOrderBook(body);
  assert.equal(b.bids[0].price, 1.08354);
  assert.ok(Math.abs(b.bids[0].amount - 5245.9104109 / 1.08354) < 1e-9);
});

test('zero-price bids are dropped and counted, never divided by', () => {
  const b = decodeOrderBook(body);
  assert.equal(b.bids.length, 2);
  assert.ok(b.bids.every(x => Number.isFinite(x.amount)));
  assert.equal(b.droppedZeroPrice, 1);
});

test('prices convert to USD with a stated quote price', () => {
  const b = decodeOrderBook(body, 0.25);   // e.g. a book quoted in XLM at $0.25
  assert.equal(b.asks[0].price, 1.084082 * 0.25);
  assert.equal(b.asks[0].amount, 4865.2939368);
});

// ---------------------------------------------------------------- full depth from /offers
// Horizon /order_book stops at 200 levels. XLM/USDC asks reached only +37% above
// fair on 2026-12-17; the rest of its 3,181 offers come from paging /offers.

test('a side with 200 levels is truncated', () => {
  const lv = Array.from({ length: 200 }, () => ({ price: '1', amount: '1' }));
  assert.deepEqual(isTruncated({ asks: lv, bids: [] }), { asks: true, bids: false });
  assert.deepEqual(isTruncated({ asks: lv.slice(1), bids: lv }), { asks: false, bids: true });
});

test('ask offers (selling base for quote): amount in base, price_r in quote per base', () => {
  const asks = askLevelsFromOffers([
    { amount: '500.0000000', price_r: { n: 3, d: 20 } },     // 0.15 USDC per XLM
    { amount: '100.0000000', price_r: { n: 113, d: 1000 } }, // 0.113
  ]);
  assert.deepEqual(asks, [{ price: 0.113, amount: 100 }, { price: 0.15, amount: 500 }]);
});

test('bid offers (selling quote for base): price inverted, amount converted to base units', () => {
  // Sells 11.3 USDC at 1000/113 XLM per USDC → bids 0.113 USDC per XLM for 100 XLM.
  const bids = bidLevelsFromOffers([
    { amount: '11.3000000', price_r: { n: 1000, d: 113 } },
    { amount: '2.0000000', price_r: { n: 10, d: 1 } },       // 0.1 USDC per XLM, 20 XLM
  ]);
  assert.equal(bids.length, 2);
  assert.ok(Math.abs(bids[0].price - 0.113) < 1e-12 && Math.abs(bids[0].amount - 100) < 1e-9);
  assert.ok(Math.abs(bids[1].price - 0.1) < 1e-12 && Math.abs(bids[1].amount - 20) < 1e-9);
});

test('offer levels convert to USD with the stated quote price', () => {
  assert.equal(askLevelsFromOffers([{ amount: '1', price_r: { n: 2, d: 1 } }], 0.5)[0].price, 1);
});
