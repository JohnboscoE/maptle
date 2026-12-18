// cost-model.ts — oracle manipulation risk for one (pool, collateral asset) pair.
// Pure functions, no I/O, no dependencies. All money in USD.
//
// Question answered: for this collateral reserve, does it cost less to push the
// oracle price up than the pool would lose if it were pushed? If so, by how much,
// and what guard would close the gap?
//
// Lesson built in from Feb 22 2026: the YieldBlox pool HAD a 10% deviation check.
// It compared each oracle window to the previous window — which the same trade
// also set. A guard is only as good as what it is anchored to.

export interface Level {
  price: number;  // USD per unit of the collateral asset
  amount: number; // units of the collateral asset resting at this price
}

export type Guard =
  | { kind: 'none' }
  // Compares each new oracle window to the window(s) before it. Limits how FAST
  // the price moves, not how FAR. Defeated by agreeing consecutive windows.
  | { kind: 'self'; maxDev: number; windows: number }
  // Compares the oracle price to an independent reference (another feed, NAV).
  // Bounds the level itself: price can't exceed (1 + maxDev) × reference.
  | { kind: 'anchored'; maxDev: number };

export interface ReserveRisk {
  fairPrice: number;          // P — reference value. A stated input: RedStone feed, issuer NAV, ...
  asks: Level[];              // honest resting asks on the oracle's source market, in USD
  collateralFactor: number;   // c — Blend c_factor of the collateral reserve, in [0, 1]
  liabilityFactor: number;    // l — Blend l_factor of the asset that gets borrowed, in [0, 1]
  availableLiquidity: number; // L — USD the pool could lend out right now
  supplyCapRemaining: number; // units of collateral still depositable (Infinity if uncapped)
  periodsAveraged: number;    // N — oracle periods the pool averages (1 = latest price only)
  guard: Guard;
  emptyWindowsRepeat: boolean; // does a window with no trades repeat the last price? (verify for Reflector)
  bids?: Level[];              // honest resting bids — what liquidators could sell seized collateral into
}

export type Tier = 'CRITICAL' | 'HIGH' | 'WATCH' | 'OK';

export interface Point { k: number; cost: number; extractable: number; margin: number }

export interface Score {
  tier: Tier;
  best: Point;               // most profitable k, or the closest call if none pays
  ceilingCost: number;       // cost to clear every honest ask up to the bound
  ratio: number;             // max EV/cost over all k — >1 means profitable somewhere
  safeAnchoredCap: number;   // largest ANCHORED deviation cap under which extraction can't pay
  unbounded: boolean;        // no guard caps the price level (guard is none or self-referential)
  notCollateral: boolean;    // c·l = 0: deposits back no borrowing, so nothing is extractable
  guardNote: string;
}

const UNBOUNDED_K = 1e6;

export const effectiveFactor = (r: ReserveRisk) => r.collateralFactor * r.liabilityFactor;

/** c·l = 0 (e.g. c_factor 0 after a pool disables an asset): the reserve backs no borrowing. */
export const isNotCollateral = (r: ReserveRisk) => effectiveFactor(r) <= 0;

/**
 * How many oracle windows need a manipulated print. A self-referential guard
 * needs `windows` consecutive agreeing windows — unless empty windows repeat the
 * last price, in which case one trade in a dead market fills all of them.
 */
export function effectivePeriods(r: ReserveRisk): number {
  if (r.guard.kind === 'self' && !r.emptyWindowsRepeat) {
    return Math.max(r.periodsAveraged, r.guard.windows);
  }
  return r.periodsAveraged;
}

/** Only an anchored guard bounds the price level. */
export const maxMultiple = (r: ReserveRisk) =>
  r.guard.kind === 'anchored' ? 1 + r.guard.maxDev : UNBOUNDED_K;

/**
 * Premium over fair value paid to clear every honest ask priced at or below k·P,
 * once per window that needs a print. Asks below fair value count negatively.
 * Fees are ignored, which understates cost — the conservative side for a risk tool.
 */
export function bookCost(r: ReserveRisk, k: number): number {
  const target = k * r.fairPrice;
  let premium = 0;
  for (const a of r.asks) {
    if (a.price <= target) premium += a.amount * (a.price - r.fairPrice);
  }
  return Math.max(0, premium) * effectivePeriods(r);
}

/**
 * Value the pool loses if collateral is valued at k·P: borrowed amount minus the
 * true value of the collateral behind it. Zero unless k·f > 1.
 * Uncapped case simplifies to L·(1 − 1/(k·f)).
 */
export function extractable(r: ReserveRisk, k: number): number {
  const f = effectiveFactor(r);
  if (k * f <= 1) return 0;
  const unitsToDrain = r.availableLiquidity / (k * r.fairPrice * f);
  const units = Math.min(r.supplyCapRemaining, unitsToDrain);
  return units * r.fairPrice * (k * f - 1);
}

/**
 * Cost to move a constant-product pool's price by k, given its quote-side reserve y:
 * y·(√k + 1/√k − 2). Only counts as defence if the price-setting path is forced
 * through the pool — verify CAP-38 offer/pool crossing before adding it to cost.
 */
export const ammCost = (quoteReserve: number, k: number) =>
  quoteReserve * (Math.sqrt(k) + 1 / Math.sqrt(k) - 2);

/**
 * Largest deviation cap, ANCHORED TO AN INDEPENDENT PRICE, under which extraction
 * is structurally unprofitable: if bound·c·l ≤ 1, borrowing never exceeds the
 * collateral's true value. Means nothing for a self-referential guard.
 * Returned as a fraction above fair: 0.17 means "cap at +17% of the reference".
 */
export const safeAnchoredCap = (r: ReserveRisk) => 1 / effectiveFactor(r) - 1;

function candidates(r: ReserveRisk, kMax: number): number[] {
  // bookCost is a step function of k: it jumps at each ask level. Between steps
  // extractable() keeps rising while cost stays flat, so the optimum sits just
  // below a step, or at the top of the range.
  const ks = new Set<number>([kMax]);
  for (const a of r.asks) {
    const step = a.price / r.fairPrice;
    if (step > 1 && step <= kMax) ks.add(step * (1 - 1e-9));
  }
  for (const g of [1.05, 1.1, 1.25, 1.5, 2, 3, 5, 10, 20, 50, 100]) if (g <= kMax) ks.add(g);
  return [...ks].sort((a, b) => a - b);
}

function describeGuard(r: ReserveRisk): string {
  if (isNotCollateral(r)) {
    return `Not collateral: c_factor × l_factor is 0, so this reserve backs no borrowing ` +
      `and price manipulation has nothing to extract. Guard is irrelevant at this setting.`;
  }
  const cap = (safeAnchoredCap(r) * 100).toFixed(1);
  switch (r.guard.kind) {
    case 'none':
      return `No guard. An independent-anchored cap at or below +${cap}% would close this.`;
    case 'self':
      return `Guard compares each window to the previous one (±${r.guard.maxDev * 100}%). ` +
        `It limits speed, not level` +
        (r.emptyWindowsRepeat ? `; in a dead market one trade sets every window it compares. ` : `. `) +
        `Anchor it to an independent price at or below +${cap}%.`;
    case 'anchored':
      return r.guard.maxDev <= safeAnchoredCap(r)
        ? `Anchored cap +${r.guard.maxDev * 100}% is within the safe +${cap}%.`
        : `Anchored cap +${r.guard.maxDev * 100}% exceeds the safe +${cap}%. Tighten it.`;
  }
}

export function score(r: ReserveRisk): Score {
  const kMax = maxMultiple(r);
  let best: Point = { k: 1, cost: 0, extractable: 0, margin: -Infinity };
  let closest: Point | null = null;
  let ratio = 0;

  for (const k of candidates(r, kMax)) {
    const cost = bookCost(r, k);
    const ev = extractable(r, k);
    const margin = ev - cost;
    if (margin > best.margin) best = { k, cost, extractable: ev, margin };
    if (ev > 0) {
      const rk = cost === 0 ? Infinity : ev / cost;
      if (rk > ratio) { ratio = rk; closest = { k, cost, extractable: ev, margin }; }
    }
  }
  if (best.margin <= 0 && closest) best = closest;

  // Only an anchored guard caps the level. Resting asks do not: clearing them is
  // already counted in cost. (Checking "best k is past the top ask" let a single
  // dust ask at the maximum price — seen live on USTRY/USDC — downgrade CRITICAL.)
  const unbounded = r.guard.kind !== 'anchored';

  let tier: Tier;
  if (best.margin > 0 && unbounded) tier = 'CRITICAL';
  else if (best.margin > 0) tier = 'HIGH';
  else if (ratio > 0.1) tier = 'WATCH';
  else tier = 'OK';

  return {
    tier, best, ceilingCost: bookCost(r, kMax), ratio,
    safeAnchoredCap: safeAnchoredCap(r), unbounded, notCollateral: isNotCollateral(r),
    guardNote: describeGuard(r),
  };
}

// ---------------------------------------------------------------------------
// Safe listing size: how much of this collateral can the pool accept at all?
//
// Two independent limits, both read from the same order book:
//   manipulation — pushing the price up must cost more than it extracts (asks)
//   liquidation  — seized collateral must be sellable for at least the debt (bids)
// Monitoring tools watch prices and guard libraries filter them; this turns the
// same data into the two parameters a pool admin actually sets.
// ---------------------------------------------------------------------------

export interface Listing {
  manipulationUnits: number;   // max collateral units before manipulation pays (Infinity = never pays)
  liquidationUnits: number;    // max collateral units liquidators can sell without bad debt
  safeUnits: number;           // min of the two
  safeUsd: number;             // safeUnits × fair price
  // 'not-collateral': c·l = 0, deposits back nothing, so no amount is unsafe (safeUnits = Infinity)
  binding: 'manipulation' | 'liquidation' | 'not-collateral';
  maxSafeLiquidity?: number;   // unbounded oracle only: pool liquidity above this is drainable
}

/**
 * Most collateral units the pool can accept before price manipulation pays.
 * With an attacker free to choose deposit size q ≤ cap and multiple k ≤ kMax:
 *   EV = min(q·P·(k·f − 1), L·(1 − 1/(k·f)))
 * For each k, if even the liquidity-limited loss is below cost, any cap is safe
 * at that k; otherwise the cap must be ≤ cost / (P·(k·f − 1)).
 * Unbounded oracles: the attacker can deposit a sliver at a huge k, so no supply cap
 * helps; only pool liquidity does. The pool is safe only if the attack fails at EVERY k:
 *   L·(1 − 1/(k·f)) ≤ cost(k)  for each k where the cap doesn't already make it fail,
 * so max safe liquidity = min over those k of cost(k) / (1 − 1/(k·f)). (Before Dec 18 this
 * used only k = kMax, the cost to clear every ask, and called a book like AQUA's safe while
 * score() found a profitable attack at k ≈ 2.6.)
 */
export function manipulationLimit(r: ReserveRisk): { units: number; maxSafeLiquidity?: number } {
  const f = effectiveFactor(r);
  const kMax = maxMultiple(r);
  if (kMax * f <= 1) return { units: Infinity };
  if (r.guard.kind !== 'anchored') {
    let maxSafe = Infinity;
    for (const k of candidates(r, kMax)) {
      if (k * f <= 1) continue;
      const cost = bookCost(r, k);
      // The supply cap bounds the loss at this k whatever the liquidity: no constraint from it.
      if (r.supplyCapRemaining * r.fairPrice * (k * f - 1) <= cost) continue;
      maxSafe = Math.min(maxSafe, cost / (1 - 1 / (k * f)));
    }
    return { units: r.availableLiquidity <= maxSafe ? Infinity : 0, maxSafeLiquidity: maxSafe };
  }
  let units = Infinity;
  for (const k of candidates(r, kMax)) {
    if (k * f <= 1) continue;
    const cost = bookCost(r, k);
    if (r.availableLiquidity * (1 - 1 / (k * f)) <= cost) continue;
    units = Math.min(units, cost / (r.fairPrice * (k * f - 1)));
  }
  return { units };
}

/**
 * Blend's liquidation premium (est_incentive): at block 200 of an auction the liquidator receives
 * collateral worth premium × the debt it repays, at the oracle price. Single collateral and debt
 * asset. Source: blend-contracts-v2 v2.0.0 (commit c19abee, the pool wasm deployed on V2 and v2.1),
 * pool/src/auctions/user_liquidation_auction.rs:107-125; avg_lf there is 1/l, so cf/avg_lf = c·l.
 */
export const liquidationPremium = (r: ReserveRisk) => 1 + (1 - effectiveFactor(r)) / 2;

/**
 * Most collateral units liquidators could sell into resting bids while still
 * recovering the debt they repay. At the liquidation threshold debt ≈ value × f
 * (Blend allows an auction once liabilities/l exceed collateral·c), so the average
 * sale price must stay ≥ P·f. Bids above P·f build a surplus that bids below it
 * can draw down — but only up to the auction price P/premium: above it the
 * liquidator, not the pool, keeps the difference (Q9, MAPTLE.md §12).
 */
export function liquidationLimit(r: ReserveRisk): number {
  const floor = r.fairPrice * effectiveFactor(r);
  const auctionPrice = r.fairPrice / liquidationPremium(r);
  const bids = [...(r.bids ?? [])].sort((a, b) => b.price - a.price);
  let units = 0;
  let surplus = 0;
  for (const b of bids) {
    if (b.price >= floor) {
      units += b.amount;
      surplus += b.amount * (Math.min(b.price, auctionPrice) - floor);
    } else {
      const take = Math.min(b.amount, surplus / (floor - b.price));
      units += take;
      surplus -= take * (floor - b.price);
      if (take < b.amount) break;
    }
  }
  return units;
}

export function safeListing(r: ReserveRisk): Listing {
  if (isNotCollateral(r)) {
    return { manipulationUnits: Infinity, liquidationUnits: Infinity, safeUnits: Infinity,
      safeUsd: Infinity, binding: 'not-collateral' };
  }
  const m = manipulationLimit(r);
  const liquidationUnits = liquidationLimit(r);
  const safeUnits = Math.min(m.units, liquidationUnits);
  return {
    manipulationUnits: m.units,
    liquidationUnits,
    safeUnits,
    safeUsd: safeUnits * r.fairPrice,
    binding: m.units < liquidationUnits ? 'manipulation' : 'liquidation',
    maxSafeLiquidity: m.maxSafeLiquidity,
  };
}
