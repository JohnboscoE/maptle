import { rpc, Contract, scValToNative, nativeToScVal, TransactionBuilder, Account, Keypair, Networks, BASE_FEE, xdr, Address } from '@stellar/stellar-sdk';
export const RPC_URL = process.env.RPC_URL || 'https://mainnet.sorobanrpc.com';
export const server = new rpc.Server(RPC_URL);
export const J = (o) => JSON.stringify(o, (k, v) => typeof v === 'bigint' ? v.toString() : (v instanceof Uint8Array || v?.type === 'Buffer') ? Buffer.from(v.data ?? v).toString('hex') : v);
export async function instance(id) {
  const r = await server.getLedgerEntries(new Contract(id).getFootprint());
  const inst = r.entries[0].val.contractData.val.instance;
  return { ledger: r.latestLedger, wasm: inst.executable.wasm ? Buffer.from(inst.executable.wasm).toString('hex') : J(inst.executable),
    storage: (inst.storage || []).map(e => [scValToNative(e.key), scValToNative(e.val)]) };
}
// Read-only simulation. Source account need not exist? we test that.
const SRC = process.env.SIM_SOURCE || Keypair.random().publicKey();
export async function call(id, fn, ...args) {
  const tx = new TransactionBuilder(new Account(SRC, '0'), { fee: BASE_FEE, networkPassphrase: Networks.PUBLIC })
    .addOperation(new Contract(id).call(fn, ...args)).setTimeout(30).build();
  const sim = await retry(() => server.simulateTransaction(tx));
  if (rpc.Api.isSimulationSuccess(sim)) return { ok: true, ledger: sim.latestLedger, value: scValToNative(sim.result.retval) };
  return { ok: false, ledger: sim.latestLedger, error: String(sim.error).slice(0, 300) };
}
export { nativeToScVal, Address, xdr, scValToNative };

export async function retry(f, n = 4) { for (let i = 0; ; i++) { try { return await f(); } catch (e) { if (i >= n) throw e; await new Promise(r => setTimeout(r, 1500 * (i + 1))); } } }
