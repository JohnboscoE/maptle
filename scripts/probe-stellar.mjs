#!/usr/bin/env node
// Day-1 feasibility probe. Run BEFORE writing product code.
//   npm i @stellar/stellar-sdk
//   node probe-stellar.mjs
//
// Answers five questions. Q2 is the one that decides the architecture.

import { rpc, Contract, scValToNative, Address, Horizon } from '@stellar/stellar-sdk';

const RPC_URL     = process.env.RPC_URL     || 'https://mainnet.sorobanrpc.com';
const HORIZON_URL = process.env.HORIZON_URL || 'https://horizon.stellar.org';

// Blend v2.1 mainnet (docs.blend.capital/mainnet-deployments)
const POOL_FACTORY = 'CACUXRNBUFV7BFPKUDLVJFQI6H7EHHNSJPOFJSCWJCYUUYMORM6C63AL';
const BACKSTOP     = 'CCS4AZ5ORM6VLLPJTJUFRNXWBMHOO3L5WHHRPL2ZMILE35ZDMQFHOQMJ';

// Reflector (seen in the stellar-data crate — RE-VERIFY against reflector.network/docs)
const REFLECTOR_STELLAR = 'CALI2BYU2JE6WVRUFYTS6MSBNEHGJ35P4AVCZYF3B6QOE3QKOB2PLE6M';
const REFLECTOR_CRYPTO  = 'CAFJZQWSED6YAWZU3GWRTOCNPPCGBN32L7QV43XX5LZLFTK6JLN34DLN';

const server  = new rpc.Server(RPC_URL, { allowHttp: false });
const horizon = new Horizon.Server(HORIZON_URL);

const ok = (q, v) => console.log(`\x1b[32mPASS\x1b[0m ${q}: ${v}`);
const no = (q, v) => console.log(`\x1b[31mFAIL\x1b[0m ${q}: ${v}`);

// ---------------------------------------------------------------- Q1
// How far back can RPC see? Decides whether any history work goes to Horizon.
async function q1() {
  try {
    const h = await server.getHealth();
    const days = (h.ledgerRetentionWindow * 5) / 86400;
    ok('Q1 RPC retention',
      `${h.ledgerRetentionWindow} ledgers (~${days.toFixed(1)}d), oldest=${h.oldestLedger}, latest=${h.latestLedger}`);
    if (days < 300) {
      console.log('     -> Feb 2026 is OUT of range. All historical work must go through Horizon.');
    }
  } catch (e) { no('Q1 RPC retention', e.message); }
}

// ---------------------------------------------------------------- Q2
// THE DECIDING QUESTION. Does the Pool Factory keep an enumerable list of
// deployed pools in its own storage, or does it only emit deploy events?
// If only events: you cannot enumerate pools older than the retention window,
// and pool discovery needs a different source entirely.
async function q2() {
  try {
    const entries = await server.getContractData(
      POOL_FACTORY, 'Pools', rpc.Durability.Persistent).catch(() => null);
    if (entries) { ok('Q2 factory storage', 'a "Pools" key exists — enumeration may be possible'); }
    else { no('Q2 factory storage', 'no "Pools" key under that name'); }
  } catch (e) { no('Q2 factory storage', e.message); }

  // Dump whatever instance storage the factory exposes, and read the key names.
  try {
    const inst = await server.getContractData(
      POOL_FACTORY, 'instance', rpc.Durability.Persistent);
    console.log('     instance storage:',
      JSON.stringify(scValToNative(inst.val.contractData().val()), null, 2).slice(0, 1200));
  } catch (e) { console.log('     instance storage unreadable:', e.message); }

  // Fallback path: can Horizon see historical invocations of the factory?
  try {
    const ops = await horizon.operations().forAccount(POOL_FACTORY).limit(5).order('asc').call();
    ok('Q2b horizon factory history', `${ops.records.length} ops, earliest ${ops.records[0]?.created_at}`);
  } catch (e) { no('Q2b horizon factory history', e.message); }
}

// ---------------------------------------------------------------- Q3
// Can a pool's config and its oracle be read without writing any Rust?
// Fill POOL_ID from mainnet.blend.capital.
async function q3(POOL_ID) {
  if (!POOL_ID) { console.log('SKIP Q3: set POOL_ID to a live pool from mainnet.blend.capital'); return; }
  for (const fn of ['get_config', 'get_pool_config', 'get_reserve_list', 'get_market']) {
    try {
      const tx = new Contract(POOL_ID).call(fn);
      const sim = await server.simulateTransaction(
        // a read-only simulate needs a funded source; any account works
        await buildReadTx(tx));
      if (rpc.Api.isSimulationSuccess(sim)) {
        ok(`Q3 ${fn}`, JSON.stringify(scValToNative(sim.result.retval)).slice(0, 400));
      } else { no(`Q3 ${fn}`, 'simulation error'); }
    } catch (e) { no(`Q3 ${fn}`, e.message); }
  }
}

// ---------------------------------------------------------------- Q4
// Orderbook depth for a thin pair. Horizon caps at 200 price levels —
// irrelevant for a market this empty, which is the whole point.
async function q4(code, issuer) {
  if (!issuer) { console.log('SKIP Q4: pass an RWA asset code + issuer'); return; }
  try {
    const ob = await horizon.orderbook(
      new (await import('@stellar/stellar-sdk')).Asset(code, issuer),
      (await import('@stellar/stellar-sdk')).Asset.native()
    ).limit(200).call();
    const askDepth = ob.asks.reduce((s, a) => s + (+a.amount * +a.price), 0);
    const bidDepth = ob.bids.reduce((s, b) => s + (+b.amount * +b.price), 0);
    ok('Q4 orderbook', `${code}: ${ob.asks.length} asks / ${ob.bids.length} bids, ` +
       `ask depth ~${askDepth.toFixed(2)}, bid depth ~${bidDepth.toFixed(2)}`);
    console.log('     -> cost to clear the book and reprice:', askDepth.toFixed(2));
  } catch (e) { no('Q4 orderbook', e.message); }
}

// ---------------------------------------------------------------- Q5
// Does Horizon still hold Feb 2026 trades? Decides whether the replay is real.
async function q5(code, issuer) {
  if (!issuer) { console.log('SKIP Q5: pass the asset to check history for'); return; }
  try {
    const sdk = await import('@stellar/stellar-sdk');
    const t = await horizon.trades()
      .forAssetPair(new sdk.Asset(code, issuer), sdk.Asset.native())
      .order('asc').limit(1).call();
    ok('Q5 horizon trade history', `earliest retained trade ${t.records[0]?.ledger_close_time}`);
  } catch (e) { no('Q5 horizon trade history', e.message); }
}

async function buildReadTx() { throw new Error('fill in: TransactionBuilder with any funded source account'); }

await q1();
await q2();
await q3(process.env.POOL_ID);
await q4(process.env.ASSET_CODE, process.env.ASSET_ISSUER);
await q5(process.env.ASSET_CODE, process.env.ASSET_ISSUER);
