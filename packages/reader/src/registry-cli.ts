// MAPTLE risk registry on Stellar testnet (packages/registry, MAPTLE.md §10). From the repo root:
//   npm run registry:deploy    upload packages/registry's wasm and create the contract (admin = ATTEST_SECRET)
//   npm run registry:publish   write the latest *attested* snapshot to the registry, in batches
//   npm run registry:verify    read every record back and compare it with the attested snapshot
//
// Only an attested snapshot is published (snapshots/attestations.json), so every record traces
// to a testnet attestation and its JSON. Deployment and publications are recorded in
// snapshots/registry.json. Time bounds come from Horizon, not the local clock.

import { existsSync, readFileSync, writeFileSync, copyFileSync, mkdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import {
  Horizon, rpc, Keypair, Networks, TransactionBuilder, Operation, Address, BASE_FEE, xdr, scValToNative,
  type Transaction,
} from '@stellar/stellar-sdk';
import { registryEntries, entryVal, keyVal, riskVal, type RegistryEntry } from './registry.ts';
import { assertPublishable, txHashHex } from './attest.ts';
import { retry } from './retry.ts';

const ROOT = new URL('../../../', import.meta.url);
const path = (rel: string) => fileURLToPath(new URL(rel, ROOT));
if (existsSync(path('.env'))) process.loadEnvFile(path('.env'));

const RPC = process.env.REGISTRY_RPC_URL || 'https://soroban-testnet.stellar.org';
const HORIZON = process.env.ATTEST_HORIZON_URL || 'https://horizon-testnet.stellar.org';
const PASSPHRASE = Networks.TESTNET;
const BUILT_WASM = 'packages/registry/target/wasm32v1-none/release/maptle_registry.wasm';
const LOG = 'snapshots/registry.json';
const explorer = (kind: 'tx' | 'contract', id: string) => `https://stellar.expert/explorer/testnet/${kind}/${id}`;

interface Publication { sha256: string; ledger: number; entries: number; txs: string[] }
interface RegistryLog {
  network: 'testnet'; contractId: string; wasmHash: string; wasm: string; admin: string;
  uploadTx: string; createTx: string; publications: Publication[];
}

const readLog = (): RegistryLog | null => existsSync(path(LOG)) ? JSON.parse(readFileSync(path(LOG), 'utf8')) : null;
const writeLog = (l: RegistryLog) => writeFileSync(path(LOG), JSON.stringify(l, null, 1) + '\n');

function admin(): Keypair {
  const s = process.env.ATTEST_SECRET;
  if (!s) throw new Error('ATTEST_SECRET is not set: run `npm run attest:keygen` first');
  return Keypair.fromSecret(s);
}

const server = new rpc.Server(RPC);
const horizon = new Horizon.Server(HORIZON);

async function build(kp: Keypair, op: xdr.Operation): Promise<Transaction> {
  const account = await retry(() => server.getAccount(kp.publicKey()));
  const timebounds = await retry(() => horizon.fetchTimebounds(300));
  return new TransactionBuilder(account, { fee: BASE_FEE, networkPassphrase: PASSPHRASE, timebounds }).addOperation(op).build();
}

/** Simulate, sign, send, wait. Returns the hash and the contract call's return value. */
async function submit(kp: Keypair, op: xdr.Operation): Promise<{ hash: string; retval?: xdr.ScVal }> {
  const tx = await server.prepareTransaction(await build(kp, op));
  tx.sign(kp);
  const hash = txHashHex(tx);
  const sent = await retry(() => server.sendTransaction(tx));
  if (sent.status === 'ERROR') throw new Error(`testnet rejected ${hash}: ${JSON.stringify(sent.errorResult ?? sent)}`);
  for (let i = 0; i < 30; i++) {
    const r = await retry(() => server.getTransaction(hash));
    if (r.status === 'SUCCESS') return { hash, retval: r.returnValue };
    if (r.status === 'FAILED') throw new Error(`transaction ${hash} failed: ${explorer('tx', hash)}`);
    await new Promise(res => setTimeout(res, 2000));
  }
  throw new Error(`transaction ${hash} not confirmed after 60 s: ${explorer('tx', hash)}`);
}

async function deploy() {
  const existing = readLog();
  if (existing) { console.log(`Already deployed: ${existing.contractId}\n  ${explorer('contract', existing.contractId)}`); return; }
  if (!existsSync(path(BUILT_WASM))) throw new Error(`no ${BUILT_WASM}: run \`stellar contract build\` in packages/registry`);
  const kp = admin();
  const wasm = readFileSync(path(BUILT_WASM));
  const wasmHash = createHash('sha256').update(wasm).digest();

  const upload = await submit(kp, Operation.uploadContractWasm({ wasm }));
  console.log(`Uploaded wasm ${wasmHash.toString('hex')} (tx ${upload.hash})`);
  const create = await submit(kp, Operation.createCustomContract({
    address: new Address(kp.publicKey()), wasmHash, salt: createHash('sha256').update('maptle-registry').digest(),
    constructorArgs: [new Address(kp.publicKey()).toScVal()],
  }));
  const contractId = scValToNative(create.retval!) as string;

  // Keep the exact deployed bytes: anyone can hash them and compare with the chain.
  const kept = `packages/registry/deployed/maptle_registry-${wasmHash.toString('hex').slice(0, 8)}.wasm`;
  mkdirSync(path('packages/registry/deployed/'), { recursive: true });
  copyFileSync(path(BUILT_WASM), path(kept));
  writeLog({
    network: 'testnet', contractId, wasmHash: wasmHash.toString('hex'), wasm: kept, admin: kp.publicKey(),
    uploadTx: upload.hash, createTx: create.hash, publications: [],
  });
  console.log(`Registry deployed: ${contractId} (tx ${create.hash})\n  ${explorer('contract', contractId)}\n  record: ${LOG}`);
}

function latestAttested(): { sha256: string; ledger: number; snap: any; entries: RegistryEntry[] } {
  const atts = JSON.parse(readFileSync(path('snapshots/attestations.json'), 'utf8'));
  const a = atts[atts.length - 1];
  const bytes = readFileSync(path(a.file));
  const sha = createHash('sha256').update(bytes).digest('hex');
  if (sha !== a.sha256) throw new Error(`${a.file} does not match its attestation`);
  const snap = JSON.parse(bytes.toString('utf8'));
  assertPublishable(snap);
  return { sha256: sha, ledger: a.ledger, snap, entries: registryEntries(snap) };
}

const publishOp = (contract: string, sha: string, ledger: number, batch: RegistryEntry[]) =>
  Operation.invokeContractFunction({
    contract, function: 'publish',
    args: [xdr.ScVal.scvBytes(Buffer.from(sha, 'hex')), xdr.ScVal.scvU32(ledger), xdr.ScVal.scvVec(batch.map(entryVal))],
  });

async function publish() {
  const log = readLog();
  if (!log) throw new Error('registry not deployed: run `npm run registry:deploy`');
  const kp = admin();
  const { sha256, ledger, entries } = latestAttested();
  let pub = log.publications.find(p => p.sha256 === sha256);
  if (pub?.entries === entries.length) { console.log(`Snapshot ${sha256.slice(0, 8)}… already published (${pub.entries} records)`); return; }
  if (!pub) { pub = { sha256, ledger, entries: 0, txs: [] }; log.publications.push(pub); }

  let size = 20;
  while (pub.entries < entries.length) {
    const batch = entries.slice(pub.entries, pub.entries + size);
    try {
      const r = await submit(kp, publishOp(log.contractId, sha256, ledger, batch));
      pub.entries += batch.length;
      pub.txs.push(r.hash);
      writeLog(log); // after every batch, so an interrupted run resumes where it stopped
      console.log(`  ${pub.entries}/${entries.length} records (tx ${r.hash})`);
    } catch (e) {
      // Too many ledger writes or too large for one transaction: smaller batches.
      if (size > 1 && /resource|limit|exceed|budget/i.test(String((e as Error).message))) { size = Math.ceil(size / 2); continue; }
      throw e;
    }
  }
  console.log(`Published snapshot of mainnet ledger ${ledger} (${sha256}) to ${log.contractId}\n  ${explorer('contract', log.contractId)}`);
}

async function call(contract: string, fn: string, args: xdr.ScVal[], source: string): Promise<xdr.ScVal> {
  const account = await retry(() => server.getAccount(source));
  const tx = new TransactionBuilder(account, { fee: BASE_FEE, networkPassphrase: PASSPHRASE })
    .addOperation(Operation.invokeContractFunction({ contract, function: fn, args })).setTimeout(0).build();
  const sim = await retry(() => server.simulateTransaction(tx));
  if (!rpc.Api.isSimulationSuccess(sim)) throw new Error(`${fn}: ${(sim as any).error}`);
  return sim.result!.retval;
}

async function verify() {
  const log = readLog();
  if (!log) throw new Error('registry not deployed');
  const { sha256, ledger, entries } = latestAttested();
  const latest = scValToNative(await call(log.contractId, 'latest', [], log.admin));
  const problems: string[] = [];
  if (!latest) problems.push('latest(): nothing published');
  else {
    if (Buffer.from(latest.snapshot).toString('hex') !== sha256) problems.push(`latest().snapshot is not the attested snapshot ${sha256}`);
    if (latest.ledger !== ledger) problems.push(`latest().ledger ${latest.ledger} ≠ ${ledger}`);
    if (latest.entries !== entries.length) problems.push(`latest().entries ${latest.entries} ≠ ${entries.length}`);
  }
  const b64 = (v: xdr.ScVal) => v.toXDR('base64');
  for (const e of entries) {
    const rec = await call(log.contractId, 'get_current', [keyVal(e.key)], log.admin) as any;
    const label = `${e.key.pool.slice(0, 6)}… ${e.key.collateral.slice(0, 6)}…/${e.key.debt.slice(0, 6)}… ${e.key.scenario}`;
    if (rec.type === 'scvVoid') { problems.push(`${label}: no current record`); continue; }
    const risk = rec.map.find((f: any) => String(f.key.sym) === 'risk').val;
    if (b64(risk) !== b64(riskVal(e.risk))) problems.push(`${label}: risk differs from the snapshot`);
  }
  console.log(`${problems.length ? 'FAIL' : 'OK  '}  ${entries.length} records of snapshot ${sha256.slice(0, 8)}… (mainnet ledger ${ledger}) in ${log.contractId}`);
  for (const p of problems) console.log(`      ${p}`);
  if (problems.length) process.exit(1);
}

const cmd = process.argv[2];
const run = { deploy, publish, verify }[cmd as 'deploy' | 'publish' | 'verify'];
if (!run) { console.error('usage: registry-cli.ts deploy | publish | verify'); process.exit(2); }
await run().catch(e => { console.error(process.env.DEBUG ? e : (e as Error).message); process.exit(1); });
