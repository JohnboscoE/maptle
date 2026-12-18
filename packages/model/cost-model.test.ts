// node --experimental-strip-types --test cost-model.test.ts
//
// Fixtures are ILLUSTRATIVE. The order book and factors are invented. Fixture A is
// shaped like the published YieldBlox figures (fair ≈ $1.05, ~$5 of honest asks,
// ~$10.97M lendable) and the guard matches what Blockaid described: a 10% check
// against the immediately preceding 300s window. Replace with real state once the
// probe's Q3/Q5 come back.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  score, bookCost, extractable, ammCost, safeAnchoredCap, type ReserveRisk,
} from './cost-model.ts';

const thinBook = [
  { price: 1.10, amount: 20 },
  { price: 1.50, amount: 5 },
  { price: 3.00, amount: 1 },
];

const A: ReserveRisk = {
  fairPrice: 1.05, asks: thinBook,
  collateralFactor: 0.9, liabilityFactor: 0.95,
  availableLiquidity: 10_970_000, supplyCapRemaining: Infinity, periodsAveraged: 1,
  guard: { kind: 'none' }, emptyWindowsRepeat: true,
};

const yieldBloxGuard = { kind: 'self' as const, maxDev: 0.10, windows: 2 };

const ladder = (n: number, step: number, amount: number) =>
  Array.from({ length: n }, (_, i) => ({ price: 1 + step * (i + 1), amount }));

const deep = (amount: number): ReserveRisk => ({
  fairPrice: 1, asks: ladder(200, 0.005, amount),
  collateralFactor: 0.8, liabilityFactor: 0.9,
  availableLiquidity: 2_000_000, supplyCapRemaining: Infinity, periodsAveraged: 1,
  guard: { kind: 'none' }, emptyWindowsRepeat: true,
});

test('A — thin book, no guard: CRITICAL, ~$5 moves ~$10.97M', () => {
  const s = score(A);
  assert.equal(s.tier, 'CRITICAL');
  assert.ok(Math.abs(s.best.cost - 5.2) < 1e-9, `cost ${s.best.cost}`);
  assert.ok(s.best.extractable > 10_960_000);
});

test('A2 — the real setup: 10% self-referential guard, dead market → still CRITICAL at ~$5', () => {
  const s = score({ ...A, guard: yieldBloxGuard });
  assert.equal(s.tier, 'CRITICAL');
  assert.ok(Math.abs(s.best.cost - 5.2) < 1e-9, `one trade covers both windows: ${s.best.cost}`);
  assert.equal(s.unbounded, true);
});

test('A3 — same guard, but empty windows do NOT repeat: cost doubles, still CRITICAL', () => {
  const s = score({ ...A, guard: yieldBloxGuard, emptyWindowsRepeat: false });
  assert.equal(s.tier, 'CRITICAL');
  assert.ok(Math.abs(s.best.cost - 10.4) < 1e-9, `two prints needed: ${s.best.cost}`);
});

test('B — same thin book, ANCHORED cap just under the safe cap: OK', () => {
  const s = score({ ...A, guard: { kind: 'anchored', maxDev: safeAnchoredCap(A) - 1e-9 } });
  assert.equal(s.tier, 'OK');
  assert.equal(s.best.extractable, 0);
});

test('B2 — anchored at 10% (the number YieldBlox had, anchored correctly): OK', () => {
  const s = score({ ...A, guard: { kind: 'anchored', maxDev: 0.10 } });
  assert.equal(s.tier, 'OK');
});

test('C — anchored but loose (+200%): HIGH, bounded but still profitable', () => {
  const s = score({ ...A, guard: { kind: 'anchored', maxDev: 2 } });
  assert.equal(s.tier, 'HIGH');
  assert.equal(s.unbounded, false);
  assert.ok(s.best.margin > 6_000_000);
});

test('D — deep ladder, no guard: OK (manipulation costs ~50× what it extracts)', () => {
  const s = score(deep(1_000_000));
  assert.equal(s.tier, 'OK');
  assert.ok(s.ratio < 0.1, `ratio ${s.ratio}`);
});

test('E — medium ladder, no guard: WATCH (unprofitable, but within 10×)', () => {
  const s = score(deep(50_000));
  assert.equal(s.tier, 'WATCH');
  assert.ok(s.best.margin <= 0);
  assert.ok(s.ratio > 0.1 && s.ratio <= 1, `ratio ${s.ratio}`);
});

// Shapes seen in the live USTRY/USDC book on 2026-12-17 (amounts here are illustrative):
// a dust ask at the maximum price (2147483647) and a stale ask far above fair.

test('F — dust ask far above the search range does not downgrade CRITICAL', () => {
  const dust = { price: 2_147_483_647, amount: 0.0000004 };
  const s = score({ ...A, asks: [...thinBook, dust], guard: yieldBloxGuard });
  assert.equal(s.tier, 'CRITICAL');
  assert.equal(s.unbounded, true);
  assert.ok(Math.abs(s.best.cost - 5.2) < 1e-9, `dust is never cleared: ${s.best.cost}`);
});

test('F2 — a resting ask beyond the optimum does not downgrade CRITICAL', () => {
  const stale = { price: 100_000, amount: 1 };
  const s = score({ ...A, asks: [...thinBook, stale] });
  assert.ok(s.best.margin > 0);
  assert.equal(s.tier, 'CRITICAL', 'no guard caps the level, so a profitable point is CRITICAL');
  assert.equal(s.unbounded, true);
});

test('G — c_factor 0: not collateral, OK, no Infinity in the guard note', () => {
  const s = score({ ...A, collateralFactor: 0, guard: yieldBloxGuard });
  assert.equal(s.tier, 'OK');
  assert.equal(s.notCollateral, true);
  assert.equal(s.best.extractable, 0);
  assert.doesNotMatch(s.guardNote, /Infinity/);
  assert.match(s.guardNote, /not collateral/i);
});

test('G2 — l_factor 0 on the borrowed asset: also not collateral', () => {
  assert.equal(score({ ...A, liabilityFactor: 0 }).notCollateral, true);
  assert.equal(score(A).notCollateral, false);
});

test('averaging N periods multiplies book cost by N', () => {
  assert.equal(bookCost({ ...A, periodsAveraged: 12 }, 1e6), bookCost(A, 1e6) * 12);
});

test('supply cap limits extraction', () => {
  const ev = extractable({ ...A, supplyCapRemaining: 1 }, 10);
  assert.ok(Math.abs(ev - 1.05 * (10 * 0.855 - 1)) < 1e-9);
});

test('constant-product cost: y·(√k + 1/√k − 2)', () => {
  assert.ok(Math.abs(ammCost(1000, 100) - 8100) < 1e-9);
  assert.equal(ammCost(1000, 1), 0);
});

test('safe anchored cap = 1/(c·l) − 1', () => {
  assert.ok(Math.abs(safeAnchoredCap(A) - (1 / 0.855 - 1)) < 1e-12);
});

// ---------------------------------------------------------------- safe listing

import { safeListing, liquidationLimit, liquidationPremium } from './cost-model.ts';

const thinBids = [
  { price: 1.04, amount: 10 },
  { price: 1.00, amount: 50 },
  { price: 0.90, amount: 100 },
  { price: 0.50, amount: 1000 },
];

test('L1 — raw feed: no safe listing; pool liquidity above ~$5 is drainable', () => {
  const l = safeListing({ ...A, bids: thinBids });
  assert.equal(l.safeUnits, 0);
  assert.equal(l.binding, 'manipulation');
  // min over k of cost(k)/(1 − 1/(k·f)) is approached at the top of the search range (k = 10⁶): 5.2000061.
  assert.ok(Math.abs((l.maxSafeLiquidity ?? 0) - 5.2) < 1e-4);
});

test('L2 — anchored at a safe 10%: manipulation never pays, thin bids cap the listing', () => {
  const l = safeListing({ ...A, bids: thinBids, guard: { kind: 'anchored', maxDev: 0.10 } });
  assert.equal(l.manipulationUnits, Infinity);
  assert.equal(l.binding, 'liquidation');
  assert.ok(l.safeUsd < 1_000, `a perfect oracle still only supports ~$${l.safeUsd.toFixed(0)}`);
});

test('L3 — anchored but loose (+200%): manipulation caps the listing below liquidation', () => {
  const deepBids = Array.from({ length: 50 }, (_, i) => ({ price: 1.04 - 0.002 * i, amount: 1_000_000 }));
  const l = safeListing({ ...A, bids: deepBids, guard: { kind: 'anchored', maxDev: 2 } });
  assert.equal(l.binding, 'manipulation');
  assert.ok(l.manipulationUnits > 0 && l.manipulationUnits < l.liquidationUnits);
});

test('liquidation limit: bids above the floor are all sellable; below-floor bids draw on the surplus', () => {
  // floor = 1.05 × 0.855 = 0.89775; first three bids are above it.
  // Blend's auction pays the liquidator a premium: at block 200 it takes collateral at P / premium,
  // premium = 1 + (1 − 0.855)/2 = 1.0725, so P / premium = 0.979021. The surplus above that price
  // is the liquidator's, not the pool's: the 1.04 and 1.00 bids count only up to 0.979021.
  const auction = 1.05 / 1.0725;
  const above = 10 + 50 + 100;
  const surplus = 10 * (auction - 0.89775) + 50 * (auction - 0.89775) + 100 * (0.90 - 0.89775);
  const extra = surplus / (0.89775 - 0.50);
  assert.ok(Math.abs(liquidationLimit({ ...A, bids: thinBids }) - (above + extra)) < 1e-9);
});

test('liquidation premium follows Blend est_incentive: 1 + (1 − c·l)/2', () => {
  // blend-contracts-v2 v2.0.0 (c19abee) pool/src/auctions/user_liquidation_auction.rs:107-125
  assert.ok(Math.abs(liquidationPremium(A) - 1.0725) < 1e-12);
});

test('surplus above the auction price goes to the liquidator, not the pool (illustrative bids)', () => {
  // P = 1.05, f = 0.855: floor 0.89775, auction price 1.05/1.0725. Without the cap the 2.00 bid's
  // surplus would let the pool lean on 0.10 bids for about 23.8 units; with it, about 11.0.
  const auction = 1.05 / 1.0725;
  const expected = 10 + 10 * (auction - 0.89775) / (0.89775 - 0.10);
  const got = liquidationLimit({ ...A, bids: [{ price: 2.0, amount: 10 }, { price: 0.10, amount: 1000 }] });
  assert.ok(Math.abs(got - expected) < 1e-9, `${got} vs ${expected}`);
});

test('bids between the floor and the auction price are unaffected by the premium (illustrative bids)', () => {
  const bids = [{ price: 0.95, amount: 100 }, { price: 0.5, amount: 1000 }];
  const expected = 100 + 100 * (0.95 - 0.89775) / (0.89775 - 0.5);
  assert.ok(Math.abs(liquidationLimit({ ...A, bids }) - expected) < 1e-9);
});

test('no bids: nothing is safely liquidatable', () => {
  assert.equal(liquidationLimit({ ...A, bids: [] }), 0);
});

test('L4 — c_factor 0: listing is not-collateral, not a liquidation-bound number', () => {
  const l = safeListing({ ...A, bids: thinBids, collateralFactor: 0 });
  assert.equal(l.binding, 'not-collateral');
  assert.equal(l.manipulationUnits, Infinity);
  assert.equal(l.safeUnits, Infinity, 'deposits back no borrowing, so no amount is unsafe');
});

test('unbounded oracle: CRITICAL always means no safe listing (manipulation pays below the top of the book)', () => {
  // ILLUSTRATIVE book shaped like AQUA in the Dec 17-18 scans: cheap to push to a few ×P, but a huge
  // ask far above makes clearing the whole book expensive. The attack pays at moderate k, so the old
  // rule ("safe while pool liquidity is under the cost to clear every ask") wrongly called it safe.
  // The first ask (1.1) sits below 1/f = 1.17, so every profitable k costs its $100 premium.
  const r = { ...A, fairPrice: 1, asks: [{ price: 1.1, amount: 1000 }, { price: 1e5, amount: 1e6 }],
    bids: [{ price: 0.99, amount: 1e6 }], availableLiquidity: 10_000, supplyCapRemaining: 1e12, guard: { kind: 'none' as const } };
  assert.equal(score(r).tier, 'CRITICAL');
  const l = safeListing(r);
  assert.equal(l.manipulationUnits, 0);
  assert.equal(l.safeUnits, 0);
  assert.equal(l.binding, 'manipulation');
  // Safe only while liquidity ≤ min over k of cost(k) / (1 − 1/(k·f)): here the 1.1 ask's $100 premium,
  // approached just below the far ask.
  assert.ok(Math.abs((l.maxSafeLiquidity ?? 0) - 100) < 0.01, String(l.maxSafeLiquidity));
});
