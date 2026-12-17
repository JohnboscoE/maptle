import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readPool, discoverPools } from '../src/pool.ts';
import { tableChain } from './helpers.ts';

const POOL = 'CCCCIQSDILITHMM7PBSLVDT5MISSY7R26MNZXCX4H7J5JQ5FPIYOGYFS';
const USDC_SAC = 'CCW67TSZV3SSS2HXMBQ5JFGCKJNXKZM7UQUWUZPUTHXSTZLEO7SJMI75';
const XLM_SAC = 'CAS3J7GYLGXMF6TDJBBYYSE3HQ6BBSMLNUQ34T6TZMYMW2EVH34XOWMA';
const ORACLE = 'CD74A3C54EKUVEGUC6WNTUPOTHB624WFKXN3IYTFJGX3EHXDXHCYMXXR';
const USDC_ISSUER = 'GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN';

const reserve = (asset: string, c: number) => ({
  asset, scalar: 10000000n,
  config: { c_factor: c, decimals: 7, enabled: true, index: 0, l_factor: 9500000, max_util: 9000000,
    r_base: 0, r_one: 0, r_three: 0, r_two: 0, reactivity: 0, supply_cap: 10000000000000000n, util: 0 },
  data: { b_rate: 1000000000000n, b_supply: 1000000000n, backstop_credit: 0n, d_rate: 1000000000000n,
    d_supply: 0n, ir_mod: 0n, last_time: 0n },
});

const poolTable = {
  [`${POOL}.get_config`]: { bstop_rate: 2000000, max_positions: 6, min_collateral: 0n, oracle: ORACLE, status: 3 },
  [`${POOL}.get_reserve_list`]: [XLM_SAC, USDC_SAC],
  [`${POOL}.get_reserve(${XLM_SAC})`]: reserve(XLM_SAC, 7500000),
  [`${POOL}.get_reserve(${USDC_SAC})`]: reserve(USDC_SAC, 0),
  [`${XLM_SAC}.name`]: 'native',
  [`${USDC_SAC}.name`]: `USDC:${USDC_ISSUER}`,
};

test('readPool returns config and every reserve with its classic asset identity', async () => {
  const p = await readPool(tableChain(poolTable), POOL);
  assert.equal(p.id, POOL);
  assert.equal(p.config.oracle, ORACLE);
  assert.equal(p.config.status, 3);
  assert.deepEqual(p.reserves.map(r => r.asset), [XLM_SAC, USDC_SAC]);
  assert.deepEqual(p.reserves[1].classic, { code: 'USDC', issuer: USDC_ISSUER });
  assert.deepEqual(p.reserves[0].classic, { code: 'XLM', issuer: null });
  assert.equal(p.reserves[0].cFactor, 0.75);
  assert.equal(p.reserves[1].supplied, 100);
});

test('readPool records the ledger it read at', async () => {
  const p = await readPool(tableChain(poolTable, {}, 66034928), POOL);
  assert.equal(p.ledger, 66034928);
});

// ---------------------------------------------------------------- discovery

const F21 = 'CACUXRNBUFV7BFPKUDLVJFQI6H7EHHNSJPOFJSCWJCYUUYMORM6C63AL';
const F2 = 'CDSYOAVXFY7SM5S64IZPPPYB4GVGGLMQVFREPSQQEZVIWXX5R23G4QSU';
const B21 = 'CCS4AZ5ORM6VLLPJTJUFRNXWBMHOO3L5WHHRPL2ZMILE35ZDMQFHOQMJ';
const RZ_POOL = 'CBAKAZUEJBAFA2DCGBRS2WKJT3FNIMJBHTFL76AY7XMAVEINQNNIQWAO';
const NOT_A_POOL = 'CD25MNVTZDL4Y3XBCPCJXGXATV5WUHHOWMYFF4YBEGU5FCPGMYTVG5JY';

const discoveryChain = tableChain({
  [`${F21}.is_pool(${RZ_POOL})`]: true, [`${F2}.is_pool(${RZ_POOL})`]: false,
  [`${F21}.is_pool(${POOL})`]: false, [`${F2}.is_pool(${POOL})`]: true,
  [`${F21}.is_pool(${NOT_A_POOL})`]: false, [`${F2}.is_pool(${NOT_A_POOL})`]: false,
}, { [`${B21}/RZ`]: [RZ_POOL] });

const sources = {
  factories: [{ id: F21, version: 'v2.1' }, { id: F2, version: 'v2' }],
  backstops: [{ id: B21, version: 'v2.1' }],
  seeds: [{ id: POOL, name: 'YieldBloxV2', source: 'blend-utils' }, { id: NOT_A_POOL, name: 'BLND', source: 'test' }],
};

test('discovery merges reward zones and seeds, verified by a factory', async () => {
  const pools = await discoverPools(discoveryChain, sources);
  assert.deepEqual(pools.map(p => [p.id, p.version]), [[RZ_POOL, 'v2.1'], [POOL, 'v2']]);
  assert.deepEqual(pools[0].foundVia, ['reward-zone v2.1']);
  assert.deepEqual(pools[1].foundVia, ['seed YieldBloxV2 (blend-utils)']);
});

test('discovery drops candidates no known factory deployed', async () => {
  const pools = await discoverPools(discoveryChain, sources);
  assert.ok(!pools.some(p => p.id === NOT_A_POOL));
});

test('a pool found both ways is listed once with both sources', async () => {
  const both = { ...sources, seeds: [{ id: RZ_POOL, name: 'Main', source: 'test' }] };
  const pools = await discoverPools(discoveryChain, both);
  assert.equal(pools.length, 1);
  assert.deepEqual(pools[0].foundVia, ['reward-zone v2.1', 'seed Main (test)']);
});
