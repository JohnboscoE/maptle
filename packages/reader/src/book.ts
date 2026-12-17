// Reads an order book with full depth: /order_book first, then /offers paging
// for any side that hit Horizon's 200-level cap.

import type { HorizonApi } from './source.ts';
import { assetParams, orderBookPath, type ClassicAsset } from './asset.ts';
import { decodeOrderBook, isTruncated, askLevelsFromOffers, bidLevelsFromOffers, HORIZON_LEVEL_CAP, type Book } from './orderbook.ts';

export const offersPath = (selling: ClassicAsset, buying: ClassicAsset, cursor?: string) =>
  `/offers?${assetParams('selling', selling)}&${assetParams('buying', buying)}&limit=${HORIZON_LEVEL_CAP}&order=asc` +
  (cursor ? `&cursor=${cursor}` : '');

export interface BookRead {
  book: Book;
  url: string;                                  // the /order_book URL (offers URLs follow from it)
  complete: { asks: boolean; bids: boolean };   // false = depth beyond what was read exists
  offerPages: number;
}

async function allOffers(h: HorizonApi, selling: ClassicAsset, buying: ClassicAsset, maxPages: number) {
  const offers: any[] = [];
  let cursor: string | undefined;
  for (let pages = 1; pages <= maxPages; pages++) {
    const records = (await h.get(offersPath(selling, buying, cursor))).body._embedded.records as any[];
    offers.push(...records);
    if (records.length < HORIZON_LEVEL_CAP) return { offers, pages, complete: true };
    cursor = records.at(-1).paging_token;
  }
  return { offers, pages: maxPages, complete: false };
}

export async function readBook(h: HorizonApi, base: ClassicAsset, quote: ClassicAsset,
  opts: { quoteUsd?: number; maxPages?: number } = {}): Promise<BookRead> {
  const { quoteUsd = 1, maxPages = 50 } = opts;
  const { url, body } = await h.get(orderBookPath(base, quote));
  const book = decodeOrderBook(body, quoteUsd);
  const truncated = isTruncated(body);
  const complete = { asks: true, bids: true };
  let offerPages = 0;

  if (truncated.asks) {
    const r = await allOffers(h, base, quote, maxPages);
    offerPages += r.pages;
    complete.asks = r.complete;
    if (r.complete) book.asks = askLevelsFromOffers(r.offers, quoteUsd);
  }
  if (truncated.bids) {
    const r = await allOffers(h, quote, base, maxPages);
    offerPages += r.pages;
    complete.bids = r.complete;
    if (r.complete) book.bids = bidLevelsFromOffers(r.offers, quoteUsd);
  }
  return { book, url, complete, offerPages };
}
