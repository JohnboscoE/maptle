import { test } from 'node:test';
import assert from 'node:assert/strict';
import { decodeReserve, decodePoolConfig, decodeOracleWrapper } from '../src/decode.ts';

// Real get_reserve(USDC) output from the v2.1 reward-zone pool
// CBAKAZUEJBAFA2DCGBRS2WKJT3FNIMJBHTFL76AY7XMAVEINQNNIQWAO, mainnet 2026-12-17,
// as scValToNative returns it (u32 → number, i128 → bigint).
const usdcRaw = {
  asset: 'CCW67TSZV3SSS2HXMBQ5JFGCKJNXKZM7UQUWUZPUTHXSTZLEO7SJMI75',
  config: { c_factor: 9500000, decimals: 7, enabled: true, index: 1, l_factor: 9500000, max_util: 9000000,
    r_base: 300000, r_one: 400000, r_three: 50000000, r_two: 1200000, reactivity: 20,
    supply_cap: 10000000000000000n, util: 8000000 },
  data: { b_rate: 1014906464252n, b_supply: 132338989997804n, backstop_credit: 344055925n,
    d_rate: 1020316491663n, d_supply: 116018500131828n, ir_mod: 5436199n, last_time: 1797465274n },
  scalar: 10000000n,
};

const close = (a: number, b: number, tol = 1e-6) => assert.ok(Math.abs(a - b) <= tol, `${a} != ${b}`);

test('reserve factors are 7-decimal fixed point', () => {
  const r = decodeReserve(usdcRaw);
  assert.equal(r.cFactor, 0.95);
  assert.equal(r.lFactor, 0.95);
  assert.equal(r.maxUtil, 0.9);
  assert.equal(r.enabled, true);
});

test('supplied and borrowed apply the 12-decimal b_rate / d_rate, then token decimals', () => {
  const r = decodeReserve(usdcRaw);
  close(r.supplied, 13431169.6421352);
  close(r.borrowed, 11837558.902251);
});

test('available liquidity is supplied × max_util − borrowed, floored at zero', () => {
  close(decodeReserve(usdcRaw).available, 250493.7756706793, 1e-4);
  const over = { ...usdcRaw, config: { ...usdcRaw.config, max_util: 1000000 } };
  assert.equal(decodeReserve(over).available, 0);
});

test('supply cap is in token units', () => {
  assert.equal(decodeReserve(usdcRaw).supplyCap, 1_000_000_000);
});

test('values beyond 2^53 base units keep precision (BigInt maths)', () => {
  // v2.1 pool XLM reserve: b_supply 7.0e15 × b_rate 1.0001e12 would lose digits as floats.
  const xlm = { ...usdcRaw, data: { ...usdcRaw.data, b_supply: 7006209440782551n, b_rate: 1000110274343n } };
  // exact: 7006209440782551 × 1000110274343 / 10^12 = 7006982045925553 base units
  close(decodeReserve(xlm).supplied, 700698204.5925553, 1e-7);
});

test('pool config: oracle, status and min collateral', () => {
  const c = decodePoolConfig({ bstop_rate: 2000000, max_positions: 6, min_collateral: 50000000n,
    oracle: 'CCVTVW2CVA7JLH4ROQGP3CU4T3EXVCK66AZGSM4MUQPXAI4QHCZPOATS', status: 0 });
  assert.equal(c.oracle, 'CCVTVW2CVA7JLH4ROQGP3CU4T3EXVCK66AZGSM4MUQPXAI4QHCZPOATS');
  assert.equal(c.status, 0);
  assert.equal(c.backstopRate, 0.2);
  assert.equal(c.maxPositions, 6);
});

// Real instance storage of YieldBloxV2's oracle wrapper
// CD74A3C54EKUVEGUC6WNTUPOTHB624WFKXN3IYTFJGX3EHXDXHCYMXXR, as [key, value] natives.
const wrapperStorage: [unknown, unknown][] = [
  ['Admin', 'GBCAS7XIGDRZY4BMABJMGGW7J3YTITRRV5BTEMFQE5ZZSSVWHHX2ZSS4'],
  ['Assets', {
    'Stellar,CBLV4ATSIWU67CFSQU2NVRKINQIKUZ2ODSZBUJTJ43VJVRSBTZYOPNUR': { asset: ['Stellar', 'CBLV4ATSIWU67CFSQU2NVRKINQIKUZ2ODSZBUJTJ43VJVRSBTZYOPNUR'], max_dev: 10, oracle_index: 0 },
    'Stellar,CAS3J7GYLGXMF6TDJBBYYSE3HQ6BBSMLNUQ34T6TZMYMW2EVH34XOWMA': { asset: ['Stellar', 'CAS3J7GYLGXMF6TDJBBYYSE3HQ6BBSMLNUQ34T6TZMYMW2EVH34XOWMA'], max_dev: 0, oracle_index: 0 },
  }],
  ['Base', ['Stellar', 'CCW67TSZV3SSS2HXMBQ5JFGCKJNXKZM7UQUWUZPUTHXSTZLEO7SJMI75']],
  ['Decimals', 7],
  ['MaxAge', 900n],
  ['Oracles', [{ address: 'CALI2BYU2JE6WVRUFYTS6MSBNEHGJ35P4AVCZYF3B6QOE3QKOB2PLE6M', decimals: 14, index: 0, resolution: 300 }]],
];

test('oracle wrapper: per-asset max_dev as a fraction, keyed by SAC', () => {
  const w = decodeOracleWrapper(wrapperStorage);
  assert.equal(w.assets.get('CBLV4ATSIWU67CFSQU2NVRKINQIKUZ2ODSZBUJTJ43VJVRSBTZYOPNUR')?.maxDev, 0.10);
  assert.equal(w.assets.get('CAS3J7GYLGXMF6TDJBBYYSE3HQ6BBSMLNUQ34T6TZMYMW2EVH34XOWMA')?.maxDev, 0);
  assert.equal(w.assets.get('CBLV4ATSIWU67CFSQU2NVRKINQIKUZ2ODSZBUJTJ43VJVRSBTZYOPNUR')?.oracleIndex, 0);
});

test('oracle wrapper: underlying oracles, base, max age', () => {
  const w = decodeOracleWrapper(wrapperStorage);
  assert.deepEqual(w.oracles, [{ address: 'CALI2BYU2JE6WVRUFYTS6MSBNEHGJ35P4AVCZYF3B6QOE3QKOB2PLE6M', decimals: 14, resolution: 300 }]);
  assert.deepEqual(w.base, ['Stellar', 'CCW67TSZV3SSS2HXMBQ5JFGCKJNXKZM7UQUWUZPUTHXSTZLEO7SJMI75']);
  assert.equal(w.maxAgeSeconds, 900);
  assert.equal(w.decimals, 7);
});

test('storage without the wrapper keys is rejected (not an oracle wrapper)', () => {
  assert.throws(() => decodeOracleWrapper([['PoolMeta', {}]]), /not a Blend oracle wrapper/);
});
