import { server, call, J, nativeToScVal, Address, instance } from './lib.mjs';
import { rpc } from '@stellar/stellar-sdk';
const backstops = { v1: 'CAO3AGAMZVRMHITL36EJ2VZQWKYRPWMQAPDQD5YEOF3GIF7T44U4JAL3', v2: 'CAQQR5SWBXKIGZKPBZDH3KM5GQ5GUTPKB7JAFCINLZBC5WXPJKRG3IM7', 'v2.1': 'CCS4AZ5ORM6VLLPJTJUFRNXWBMHOO3L5WHHRPL2ZMILE35ZDMQFHOQMJ' };
const named = { FixedV1: 'CDVQVKOY2YSXS2IC7KN6MNASSHPAO7UN2UR2ON4OI2SKMFJNVAMDX6DP', YieldBloxV1: 'CBP7NO6F7FRDHSOFQBT2L2UWYIZ2PU76JKVRYAQTG3KZSQLYAOKIF2WB', FixedV2: 'CAJJZSGMMM3PD7N33TAPHGBUGTB43OC73HVIK2L2G6BNGGGYOSSYBXBD', YieldBloxV2: 'CCCCIQSDILITHMM7PBSLVDT5MISSY7R26MNZXCX4H7J5JQ5FPIYOGYFS' };
const pools = new Map(Object.entries(named).map(([n, id]) => [id, n]));
for (const [v, b] of Object.entries(backstops)) {
  try { const e = await server.getContractData(b, nativeToScVal('RZ', { type: 'symbol' }), rpc.Durability.Persistent);
    const { scValToNative } = await import('@stellar/stellar-sdk'); const rz = scValToNative(e.val.contractData.val);
    console.log(`backstop ${v} reward zone (${rz.length}):`, rz.join(' ')); rz.forEach(p => pools.has(p) || pools.set(p, `RZ-${v}`));
  } catch (e) { console.log(`backstop ${v} RZ:`, e.message.slice(0, 80)); }
}
const names = new Map();
async function tok(a) { if (!names.has(a)) names.set(a, (await call(a, 'name')).value ?? '?'); return names.get(a); }
for (const [id, label] of pools) {
  const cfg = await call(id, 'get_config'); const rl = await call(id, 'get_reserve_list');
  console.log(`\n### ${label} ${id} ledger=${cfg.ledger}`);
  if (!cfg.ok) { console.log('  get_config failed:', cfg.error); continue; }
  console.log('  oracle', cfg.value.oracle, 'status', cfg.value.status);
  for (const a of rl.value || []) {
    const r = await call(id, 'get_reserve', new Address(a).toScVal());
    const c = r.value?.config, d = r.value?.data;
    console.log(`  ${(await tok(a)).slice(0, 70).padEnd(70)} c=${c?.c_factor / 1e7} l=${c?.l_factor / 1e7} b_supply=${d?.b_supply} d_supply=${d?.d_supply}`);
  }
}
