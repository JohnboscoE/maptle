import { test } from 'node:test';
import assert from 'node:assert/strict';
import { decodeOrderBook } from '../src/orderbook.ts';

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
