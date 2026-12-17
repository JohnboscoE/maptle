// Horizon /order_book JSON → price levels the model takes (USD per unit, units of the collateral).

export interface Level { price: number; amount: number }

export interface Book {
  asks: Level[];             // collateral offered for sale: price in USD, amount in collateral units
  bids: Level[];             // collateral wanted: price in USD, amount in collateral units
  droppedZeroPrice: number;  // bids shown as price 0.0000000 (dust): can't be converted, worthless to a liquidator
}

/**
 * Horizon reports asks.amount in the base (selling) asset and bids.amount in the
 * counter (buying) asset. `quoteUsd` is the USD price of the counter asset; it is
 * an input the caller must state (e.g. USDC = 1 is an assumption).
 */
export function decodeOrderBook(body: any, quoteUsd = 1): Book {
  const asks = body.asks.map((o: any) => ({ price: +o.price * quoteUsd, amount: +o.amount }));
  const priced = body.bids.filter((o: any) => +o.price > 0);
  const bids = priced.map((o: any) => ({ price: +o.price * quoteUsd, amount: +o.amount / +o.price }));
  return { asks, bids, droppedZeroPrice: body.bids.length - priced.length };
}

// ---------------------------------------------------------------- full depth
// /order_book returns at most 200 price levels per side. For deep markets (XLM/USDC
// on 2026-12-17) that stops +37% above fair, and the model would treat everything
// above as free. The full ladder comes from paging /offers for that side.

export const HORIZON_LEVEL_CAP = 200;

export const isTruncated = (body: any) =>
  ({ asks: body.asks.length >= HORIZON_LEVEL_CAP, bids: body.bids.length >= HORIZON_LEVEL_CAP });

interface Offer { amount: string; price_r: { n: number | string; d: number | string } }

/** Offers selling the base asset for the quote: amount in base, price_r = quote per base. */
export function askLevelsFromOffers(offers: Offer[], quoteUsd = 1): Level[] {
  return offers
    .map(o => ({ price: (Number(o.price_r.n) / Number(o.price_r.d)) * quoteUsd, amount: +o.amount }))
    .sort((a, b) => a.price - b.price);
}

/** Offers selling the quote asset for the base: amount in quote, price_r = base per quote. */
export function bidLevelsFromOffers(offers: Offer[], quoteUsd = 1): Level[] {
  return offers
    .filter(o => Number(o.price_r.n) > 0)
    .map(o => {
      const basePerQuote = Number(o.price_r.n) / Number(o.price_r.d);
      return { price: (1 / basePerQuote) * quoteUsd, amount: +o.amount * basePerQuote };
    })
    .sort((a, b) => b.price - a.price);
}
