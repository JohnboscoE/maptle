// End to end on the recorded mainnet snapshot: chain reads → assessment → model.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { replayChain, replayHorizon, type Recording } from '../src/source.ts';
import { assessOne } from '../src/scan.ts';

const rec: Recording = JSON.parse(readFileSync(new URL('../fixtures/mainnet-2026-12-17.json', import.meta.url), 'utf8'));
const chain = replayChain(rec), horizon = replayHorizon(rec);
const target = {
  pool: 'CCCCIQSDILITHMM7PBSLVDT5MISSY7R26MNZXCX4H7J5JQ5FPIYOGYFS',          // YieldBloxV2
  collateral: 'CBLV4ATSIWU67CFSQU2NVRKINQIKUZ2ODSZBUJTJ43VJVRSBTZYOPNUR',    // USTRY
  debt: 'CCW67TSZV3SSS2HXMBQ5JFGCKJNXKZM7UQUWUZPUTHXSTZLEO7SJMI75',          // USDC
};

test('actual config: USTRY is not collateral, tier OK', async () => {
  const r = await assessOne(chain, horizon, target);
  assert.equal(r.score.tier, 'OK');
  assert.equal(r.listing.binding, 'not-collateral');
  assert.equal(r.assessment.whatIf, false);
});

test('what-if c_factor 0.9 under the current guard: CRITICAL, nothing safely listable', async () => {
  const r = await assessOne(chain, horizon, { ...target, whatIfCFactor: 0.9 });
  assert.equal(r.score.tier, 'CRITICAL');
  assert.equal(r.listing.safeUnits, 0);
  assert.equal(r.listing.binding, 'manipulation');
  assert.ok(r.score.best.cost > 100 && r.score.best.cost < 10_000, `cost ${r.score.best.cost}`);
  assert.equal(r.assessment.whatIf, true);
});

test('what-if with the guard anchored: OK, limited by liquidation depth', async () => {
  const r = await assessOne(chain, horizon, { ...target, whatIfCFactor: 0.9, guardTarget: 'anchored' });
  assert.equal(r.score.tier, 'OK');
  assert.equal(r.listing.binding, 'liquidation');
  assert.ok(r.listing.safeUsd > 100_000, `safe ${r.listing.safeUsd}`);
});

test('the result names its order book URL and the ledgers it read', async () => {
  const r = await assessOne(chain, horizon, target);
  assert.match(r.assessment.provenance.orderBook, /^https:\/\/horizon\.stellar\.org\/order_book\?selling_asset_type=credit_alphanum12&selling_asset_code=USTRY/);
  assert.ok(r.assessment.provenance.poolLedger > 66_000_000);
  assert.ok(r.assessment.provenance.fairPriceLedger > 66_000_000);
});
