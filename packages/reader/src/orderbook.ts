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
