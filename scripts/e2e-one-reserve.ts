// Feasibility check: real mainnet inputs -> cost-model.ts, for ONE reserve.
// Run: cd scripts && node --experimental-strip-types e2e-one-reserve.ts
// Every input is read live and printed with its source. Assumptions are labelled ASSUMED.
import { Horizon, Asset } from '@stellar/stellar-sdk';
import { call, Address, retry } from './lib.mjs';
import { score, safeListing, type ReserveRisk, type Level } from '../packages/model/cost-model.ts';

const HORIZON = 'https://horizon.stellar.org';
const POOL = 'CCCCIQSDILITHMM7PBSLVDT5MISSY7R26MNZXCX4H7J5JQ5FPIYOGYFS';   // YieldBloxV2 (blend-utils mainnet.contracts.json)
const USTRY_SAC = 'CBLV4ATSIWU67CFSQU2NVRKINQIKUZ2ODSZBUJTJ43VJVRSBTZYOPNUR'; // from POOL.get_reserve_list, name() = USTRY:GCRY...
const USDC_SAC = 'CCW67TSZV3SSS2HXMBQ5JFGCKJNXKZM7UQUWUZPUTHXSTZLEO7SJMI75';  // from POOL.get_reserve_list, name() = USDC:GA5Z...
const REFLECTOR = 'CALI2BYU2JE6WVRUFYTS6MSBNEHGJ35P4AVCZYF3B6QOE3QKOB2PLE6M'; // from the pool oracle wrapper's "Oracles" storage

const h = new Horizon.Server(HORIZON);
const [code, issuer] = (await call(USTRY_SAC, 'name')).value.split(':');
const [ucode, uissuer] = (await call(USDC_SAC, 'name')).value.split(':');

const res = async (a: string) => (await call(POOL, 'get_reserve', new Address(a).toScVal()));
const col = await res(USTRY_SAC), debt = await res(USDC_SAC);
const SCALAR7 = 1e7, RATE = 1e12;
const c = col.value.config.c_factor / SCALAR7;
const l = debt.value.config.l_factor / SCALAR7;
const colDec = 10 ** col.value.config.decimals, debtDec = 10 ** debt.value.config.decimals;
const colSupplied = Number(col.value.data.b_supply) * Number(col.value.data.b_rate) / RATE / colDec;
const capRemaining = Number(col.value.config.supply_cap) / colDec - colSupplied;
const usdcSupplied = Number(debt.value.data.b_supply) * Number(debt.value.data.b_rate) / RATE / debtDec;
const usdcBorrowed = Number(debt.value.data.d_supply) * Number(debt.value.data.d_rate) / RATE / debtDec;
const L = Math.max(0, usdcSupplied * debt.value.config.max_util / SCALAR7 - usdcBorrowed);

const { Address: A2, xdr } = await import('@stellar/stellar-sdk');
const lp = await call(REFLECTOR, 'lastprice', xdr.ScVal.scvVec([xdr.ScVal.scvSymbol('Stellar'), new A2(USTRY_SAC).toScVal()]));
const P = Number(lp.value.price) / 1e14;

const obUrl = `${HORIZON}/order_book?selling_asset_type=credit_alphanum12&selling_asset_code=${code}&selling_asset_issuer=${issuer}` +
  `&buying_asset_type=credit_alphanum4&buying_asset_code=${ucode}&buying_asset_issuer=${uissuer}&limit=200`;
const ob = await retry(() => h.orderbook(new Asset(code, issuer), new Asset(ucode, uissuer)).limit(200).call());
// Horizon: asks.amount is in the selling (base) asset; bids.amount is in the buying (counter) asset.
const asks: Level[] = ob.asks.map(o => ({ price: +o.price, amount: +o.amount }));
// Bids displayed as price 0.0000000 (dust) can't be converted to units and are worthless to a liquidator: drop them.
const bids: Level[] = ob.bids.filter(o => +o.price > 0).map(o => ({ price: +o.price, amount: +o.amount / +o.price }));

console.log('INPUTS (ledger', col.ledger, ')');
console.log(`  pool ${POOL} collateral ${code}:${issuer}`);
console.log(`  c_factor=${c}  l_factor(USDC)=${l}  supplied=${colSupplied.toFixed(2)} ${code}  cap remaining=${capRemaining.toExponential(3)}`);
console.log(`  USDC supplied=${usdcSupplied.toFixed(2)} borrowed=${usdcBorrowed.toFixed(2)} -> L=${L.toFixed(2)} (max_util-limited)`);
console.log(`  P=${P} from Reflector ${REFLECTOR} lastprice (ASSUMED fair: Reflector, not NAV/RedStone)`);
console.log(`  book: ${asks.length} asks, ${bids.length} bids  ${obUrl}`);
console.log('  ASSUMED: USDC = $1; guard = self-referential 10% (wrapper max_dev=10, comparison target unverified, Q7); N=1');

const fmt = (x: number) => Number.isFinite(x) ? '$' + x.toLocaleString('en-US', { maximumFractionDigits: 2 }) : 'unbounded';
for (const [label, cf] of [['ACTUAL config', c], ['WHAT-IF c_factor=0.90 (hypothetical)', 0.9]] as const) {
  for (const repeat of [true, false]) {
    const r: ReserveRisk = { fairPrice: P, asks, bids, collateralFactor: cf, liabilityFactor: l, availableLiquidity: L,
      supplyCapRemaining: capRemaining, periodsAveraged: 1, guard: { kind: 'self', maxDev: 0.10, windows: 1 }, emptyWindowsRepeat: repeat };
    const s = score(r), li = safeListing(r);
    console.log(`\n${label}, emptyWindowsRepeat=${repeat}`);
    console.log(`  tier=${s.tier}  best k=${s.best.k.toFixed(3)} cost=${fmt(s.best.cost)} extractable=${fmt(s.best.extractable)}  safeAnchoredCap=${(s.safeAnchoredCap * 100).toFixed(1)}%`);
    console.log(`  safe listing: ${li.safeUnits.toFixed(2)} ${code} = ${fmt(li.safeUsd)}  binding=${li.binding}  manip=${li.manipulationUnits.toFixed(2)} liq=${li.liquidationUnits.toFixed(2)}` +
      (li.maxSafeLiquidity !== undefined ? `  maxSafeLiquidity=${fmt(li.maxSafeLiquidity)}` : ''));
    console.log(`  guard: ${s.guardNote}`);
  }
  // Same reserve with an anchored 10% guard, for comparison.
  const ra: ReserveRisk = { fairPrice: P, asks, bids, collateralFactor: cf, liabilityFactor: l, availableLiquidity: L,
    supplyCapRemaining: capRemaining, periodsAveraged: 1, guard: { kind: 'anchored', maxDev: 0.10 }, emptyWindowsRepeat: true };
  const sa = score(ra), la = safeListing(ra);
  console.log(`  [anchored 10% instead] tier=${sa.tier} safe listing ${fmt(la.safeUsd)} binding=${la.binding}`);
}
