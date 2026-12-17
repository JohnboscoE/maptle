// Replays the recorded mainnet snapshot (fixtures/mainnet-2026-12-17.json) through
// the real reader code. No network. Re-record with `npm run record`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { replayChain, replayHorizon, type Recording } from '../src/source.ts';
import { discoverPools, readPool } from '../src/pool.ts';
import { readOracleWrapper, reflectorPrice } from '../src/oracle.ts';
import { BLEND, REFLECTOR_STELLAR, VERIFIED_WRAPPERS } from '../src/known.ts';

const rec: Recording = JSON.parse(readFileSync(new URL('../fixtures/mainnet-2026-12-17.json', import.meta.url), 'utf8'));
const chain = replayChain(rec);

const YIELDBLOX_V2 = 'CCCCIQSDILITHMM7PBSLVDT5MISSY7R26MNZXCX4H7J5JQ5FPIYOGYFS';
const USTRY_SAC = 'CBLV4ATSIWU67CFSQU2NVRKINQIKUZ2ODSZBUJTJ43VJVRSBTZYOPNUR';
const XLM_SAC = 'CAS3J7GYLGXMF6TDJBBYYSE3HQ6BBSMLNUQ34T6TZMYMW2EVH34XOWMA';

test('replay: discovery finds the v2.1 reward-zone pool and both V2 seeds', async () => {
  const pools = await discoverPools(chain, BLEND);
  assert.deepEqual(pools.map(p => p.version), ['v2.1', 'v2', 'v2']);
  assert.ok(pools.some(p => p.id === YIELDBLOX_V2));
});

test('replay: YieldBloxV2 lists USTRY with c_factor 0 (not collateral)', async () => {
  const p = await readPool(chain, YIELDBLOX_V2);
  const ustry = p.reserves.find(r => r.asset === USTRY_SAC)!;
  assert.equal(ustry.classic.code, 'USTRY');
  assert.equal(ustry.cFactor, 0);
  assert.equal(p.reserves.find(r => r.classic.code === 'USDC')!.lFactor, 0.95);
});

test('replay: YieldBloxV2 oracle wrapper has a 10% max_dev on USTRY over Reflector (300 s)', async () => {
  const p = await readPool(chain, YIELDBLOX_V2);
  const w = await readOracleWrapper(chain, p.config.oracle);
  assert.equal(w.assets.get(USTRY_SAC)?.maxDev, 0.10);
  assert.equal(w.maxAgeSeconds, 900);
  assert.deepEqual(w.oracles[0], { address: REFLECTOR_STELLAR, decimals: 14, resolution: 300 });
  assert.ok(w.ledger > 66_000_000);
});

test('replay: the wrapper read carries its wasm hash, a verified build (Q7)', async () => {
  const p = await readPool(chain, YIELDBLOX_V2);
  const w = await readOracleWrapper(chain, p.config.oracle);
  assert.equal(w.wasmHash, '8cf43882ff2e6757bef1900973ab26efb1b42b832a640a320a9b881fa501cf76');
  assert.ok(VERIFIED_WRAPPERS[w.wasmHash!]);
});

test('replay: Reflector prices USTRY near $1.08, with its timestamp', async () => {
  const p = await reflectorPrice(chain, REFLECTOR_STELLAR, USTRY_SAC);
  assert.ok(p.price > 1.0 && p.price < 1.2, `price ${p.price}`);
  assert.ok(p.timestamp > 1_790_000_000);
  assert.equal(p.decimals, 14);
});

test('replay: Reflector XLM price is a plausible USD figure', async () => {
  const p = await reflectorPrice(chain, REFLECTOR_STELLAR, XLM_SAC);
  assert.ok(p.price > 0.01 && p.price < 10, `price ${p.price}`);
});

test('replay: a non-wrapper contract is rejected', async () => {
  // The v2.1 pool's oracle is recorded; a pool id is not an oracle wrapper and was never recorded.
  await assert.rejects(readOracleWrapper(chain, YIELDBLOX_V2), /not in recording/);
});

test('replay: Horizon still serves the Feb 22 attack trade', async () => {
  const h = replayHorizon(rec);
  const key = Object.keys(rec.horizonGets).find(k => k.startsWith('/trades'))!;
  const t = (await h.get(key)).body._embedded.records[0];
  assert.equal(t.ledger_close_time, '2026-02-22T00:10:21Z');
  assert.equal(t.counter_amount, '5.3475699');
});
