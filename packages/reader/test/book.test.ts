import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readBook, offersPath } from '../src/book.ts';
import { orderBookPath } from '../src/asset.ts';
import type { HorizonApi } from '../src/source.ts';

const XLM = { code: 'XLM', issuer: null };
const USDC = { code: 'USDC', issuer: 'GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN' };

function fakeHorizon(routes: Record<string, unknown>): HorizonApi & { seen: string[] } {
  const seen: string[] = [];
  return {
    base: 'https://h', seen,
    async get(path) {
      seen.push(path);
      if (!(path in routes)) throw new Error(`no route ${path}`);
      return { url: 'https://h' + path, body: routes[path] };
    },
  };
}

const lvl = (p: string) => ({ price: p, amount: '1' });
const offer = (i: number, n: number, d: number, amount = '1') => ({ paging_token: String(i), amount, price_r: { n, d } });
const page = (records: unknown[]) => ({ _embedded: { records } });

test('a book under the level cap is read once and marked complete', async () => {
  const h = fakeHorizon({ [orderBookPath(XLM, USDC)]: { asks: [lvl('0.12')], bids: [lvl('0.11')] } });
  const r = await readBook(h, XLM, USDC);
  assert.deepEqual(r.complete, { asks: true, bids: true });
  assert.equal(r.book.asks.length, 1);
  assert.equal(h.seen.length, 1);
  assert.equal(r.url, 'https://h' + orderBookPath(XLM, USDC));
});

test('a truncated ask side is replaced by every offer, paged until a short page', async () => {
  const asks = Array.from({ length: 200 }, () => lvl('0.12'));
  const full = Array.from({ length: 200 }, (_, i) => offer(i + 1, 12, 100));
  const h = fakeHorizon({
    [orderBookPath(XLM, USDC)]: { asks, bids: [lvl('0.11')] },
    [offersPath(XLM, USDC)]: page(full),
    [offersPath(XLM, USDC, '200')]: page([offer(201, 1000, 1)]),   // a far ask the 200-level book never showed
  });
  const r = await readBook(h, XLM, USDC);
  assert.deepEqual(r.complete, { asks: true, bids: true });
  assert.equal(r.book.asks.length, 201);
  assert.equal(r.book.asks.at(-1)!.price, 1000);
  assert.equal(r.offerPages, 2);
});

test('a truncated bid side is read from offers selling the quote asset', async () => {
  const bids = Array.from({ length: 200 }, () => lvl('0.11'));
  const h = fakeHorizon({
    [orderBookPath(XLM, USDC)]: { asks: [lvl('0.12')], bids },
    [offersPath(USDC, XLM)]: page([offer(1, 10, 1, '2')]),
  });
  const r = await readBook(h, XLM, USDC);
  assert.equal(r.book.bids.length, 1);
  assert.ok(Math.abs(r.book.bids[0].amount - 20) < 1e-9);
});

test('running out of pages leaves the side marked incomplete', async () => {
  const asks = Array.from({ length: 200 }, () => lvl('0.12'));
  const full = Array.from({ length: 200 }, (_, i) => offer(i + 1, 12, 100));
  const h = fakeHorizon({
    [orderBookPath(XLM, USDC)]: { asks, bids: [] },
    [offersPath(XLM, USDC)]: page(full),
  });
  const r = await readBook(h, XLM, USDC, { maxPages: 1 });
  assert.equal(r.complete.asks, false);
  assert.equal(r.book.asks.length, 200);
});
