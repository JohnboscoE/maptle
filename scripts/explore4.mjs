import { Horizon, Asset } from '@stellar/stellar-sdk';
import { call, J, Address } from './lib.mjs';
const h = new Horizon.Server('https://horizon.stellar.org');
const A = new Asset('USTRY', 'GCRYUGD5NVARGXT56XEZI5CIFCQETYHAPQQTHO2O3IQZTHDH4LATMYWC');
const USDC = new Asset('USDC', 'GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN');
const retry = async (f, n = 4) => { for (let i = 0; ; i++) { try { return await f(); } catch (e) { if (i >= n) throw e; console.log('  retry', i + 1, e.message); await new Promise(r => setTimeout(r, 1500 * (i + 1))); } } };
let page = await retry(() => h.trades().forAssetPair(A, USDC).order('asc').limit(200).call()), n = 0, hits = [];
while (page.records.length) {
  for (const t of page.records) { n++; const p = t.price.n / t.price.d, ts = t.ledger_close_time;
    if (ts >= '2026-02-21' && ts < '2026-02-24' && p > 2) hits.push(`${ts} price=${p.toFixed(4)} base=${t.base_amount} counter=${t.counter_amount} op=${t.id.split('-')[0]}`); }
  if (page.records.at(-1).ledger_close_time >= '2026-02-24') break;
  const cur = page; page = await retry(() => cur.next());
}
console.log(`scanned ${n} USTRY/USDC trades; Feb 21-23 2026 trades priced above $2: ${hits.length}`); hits.slice(0, 30).forEach(x => console.log('  ', x));
// Does Reflector (Stellar-assets feed) price USTRY directly?
const R = 'CALI2BYU2JE6WVRUFYTS6MSBNEHGJ35P4AVCZYF3B6QOE3QKOB2PLE6M';
for (const fn of ['decimals', 'resolution', 'base']) console.log('reflector.' + fn, J(await call(R, fn)));
const assets = await call(R, 'assets'); console.log('reflector assets count', assets.value?.length);
const ustrySac = (await call('CCCCIQSDILITHMM7PBSLVDT5MISSY7R26MNZXCX4H7J5JQ5FPIYOGYFS', 'get_reserve_list')).value;
for (const a of ustrySac) { const nm = (await call(a, 'name')).value; if (/USTRY|CETES/.test(nm)) {
  const { nativeToScVal, xdr } = await import('@stellar/stellar-sdk');
  const arg = xdr.ScVal.scvVec([xdr.ScVal.scvSymbol('Stellar'), new Address(a).toScVal()]);
  console.log(nm.split(':')[0], a, 'reflector.lastprice', J(await call(R, 'lastprice', arg)));
} }
