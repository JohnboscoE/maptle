import { instance, call, J } from './lib.mjs';
import { Horizon, Asset } from '@stellar/stellar-sdk';
const h = new Horizon.Server('https://horizon.stellar.org');
const O = 'CD74A3C54EKUVEGUC6WNTUPOTHB624WFKXN3IYTFJGX3EHXDXHCYMXXR';
const oi = await instance(O); console.log('YieldBloxV2 oracle wasm', oi.wasm);
for (const [k, v] of oi.storage) console.log('  ', J(k), '=>', J(v).slice(0, 1500));
const ISS = 'GCRYUGD5NVARGXT56XEZI5CIFCQETYHAPQQTHO2O3IQZTHDH4LATMYWC';
const USDC = new Asset('USDC', 'GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN');
for (const code of ['USTRY', 'CETES', 'TESOURO']) {
  const A = new Asset(code, ISS);
  for (const [qn, Q] of [['USDC', USDC], ['XLM', Asset.native()]]) {
    try {
      const ob = await h.orderbook(A, Q).limit(200).call();
      const sum = (xs) => xs.reduce((s, o) => s + +o.amount * (xs === ob.asks ? +o.price : 1), 0);
      console.log(`\n${code}/${qn} asks=${ob.asks.length} bids=${ob.bids.length} bestAsk=${ob.asks[0]?.price} bestBid=${ob.bids[0]?.price}`,
        `askQuote~${ob.asks.reduce((s,o)=>s+ +o.amount * +o.price,0).toFixed(2)} bidQuote~${ob.bids.reduce((s,o)=>s+ +o.amount,0).toFixed(2)}`);
      const first = await h.trades().forAssetPair(A, Q).order('asc').limit(1).call();
      const last = await h.trades().forAssetPair(A, Q).order('desc').limit(1).call();
      console.log(`   trades: earliest ${first.records[0]?.ledger_close_time ?? 'none'} latest ${last.records[0]?.ledger_close_time ?? 'none'} lastPrice ${last.records[0] ? (last.records[0].price.n / last.records[0].price.d) : '-'}`);
    } catch (e) { console.log(code, qn, 'ERR', e.message); }
  }
}
