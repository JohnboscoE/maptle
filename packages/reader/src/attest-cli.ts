// Testnet attestations of a scan snapshot (MAPTLE.md §10). From the repo root:
//   npm run attest:keygen   new testnet key → .env (ATTEST_SECRET), funded by friendbot
//   npm run attest          publish snapshots/latest.json → testnet transaction
//   npm run verify          recompute every hash and compare with the transactions on testnet
//
// publish copies the attested file to snapshots/attested/<ledger>.json and appends the
// transaction to snapshots/attestations.json, so later scans don't break verification.
// It refuses while any live configuration scores CRITICAL or HIGH (MAPTLE.md §14).

import { existsSync, readFileSync, writeFileSync, appendFileSync, mkdirSync, copyFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { Horizon, Keypair, Networks } from '@stellar/stellar-sdk';
import { digestSnapshot, buildAttestation, verifyAttestation, assertPublishable, type HorizonOp } from './attest.ts';
import { retry } from './retry.ts';

const ROOT = new URL('../../../', import.meta.url);
const path = (rel: string) => fileURLToPath(new URL(rel, ROOT));
const ENV = path('.env');
const LATEST = 'snapshots/latest.json';
const LOG = 'snapshots/attestations.json';

const HORIZON = process.env.ATTEST_HORIZON_URL || 'https://horizon-testnet.stellar.org';
const FRIENDBOT = 'https://friendbot.stellar.org';
const PASSPHRASE = Networks.TESTNET;
export const explorer = (hash: string) => `https://stellar.expert/explorer/testnet/tx/${hash}`;

export interface AttestationRecord {
  network: 'testnet'; account: string; txHash: string; testnetLedger: number; submittedAt: string;
  file: string; ledger: number; ledgerClosedAt: string | null; sha256: string;
  pools: { id: string; sha256: string }[];
}

if (existsSync(ENV)) process.loadEnvFile(ENV);

const readLog = (): AttestationRecord[] => existsSync(path(LOG)) ? JSON.parse(readFileSync(path(LOG), 'utf8')) : [];

async function keygen() {
  if (process.env.ATTEST_SECRET) {
    console.log(`ATTEST_SECRET is already set; account ${Keypair.fromSecret(process.env.ATTEST_SECRET).publicKey()}`);
    return;
  }
  const kp = Keypair.random();
  const r = await retry(() => fetch(`${FRIENDBOT}?addr=${kp.publicKey()}`));
  if (!r.ok) throw new Error(`friendbot: HTTP ${r.status} ${await r.text()}`);
  appendFileSync(ENV, `${existsSync(ENV) ? '\n' : ''}# Testnet key for attestations (MAPTLE.md §13). Never commit.\nATTEST_SECRET=${kp.secret()}\n`);
  console.log(`Funded testnet account ${kp.publicKey()}; secret saved to .env`);
}

async function publish() {
  const secret = process.env.ATTEST_SECRET;
  if (!secret) throw new Error('ATTEST_SECRET is not set: run `npm run attest:keygen` first');
  const kp = Keypair.fromSecret(secret);

  const bytes = readFileSync(path(LATEST));
  const snap = JSON.parse(bytes.toString('utf8'));
  assertPublishable(snap);
  const d = digestSnapshot(bytes);
  const sha = d.snapshot.toString('hex');
  const done = readLog().find(a => a.sha256 === sha);
  if (done) { console.log(`Already attested: ${explorer(done.txHash)}`); return; }

  const server = new Horizon.Server(HORIZON);
  // A run that submitted but died before writing the record leaves the attestation on chain:
  // find it by its memo rather than publishing the same snapshot twice.
  const memo = d.snapshot.toString('base64');
  const recent = await retry(() => server.transactions().forAccount(kp.publicKey()).order('desc').limit(50).call());
  let hash = recent.records.find(t => t.successful && t.memo_type === 'hash' && t.memo === memo)?.hash;

  if (hash) console.log(`Found an earlier submission of this snapshot on testnet; recording it.`);
  else {
    const account = await retry(() => server.loadAccount(kp.publicKey()));
    const tx = buildAttestation(d, account, PASSPHRASE, await retry(() => server.fetchTimebounds(300)));
    tx.sign(kp);
    hash = tx.hash().toString('hex');
    // Resubmitting the same signed envelope is safe: the sequence number lets it apply once.
    for (let i = 1, done = false; !done; i++) {
      try {
        await server.submitTransaction(tx);
        done = true;
      } catch (e) {
        const res = (e as any)?.response;
        const codes = res?.data?.extras?.result_codes;
        if (await server.transactions().transaction(hash).call().catch(() => null)) done = true;
        else if (codes) throw new Error(`testnet rejected the transaction: ${JSON.stringify(codes)}`);
        else if (i === 4) throw new Error(`submit failed: HTTP ${res?.status ?? '?'} ${(e as Error).message} ${JSON.stringify(res?.data ?? '').slice(0, 300)}`);
        else await new Promise(r => setTimeout(r, 2000 * i));
      }
    }
  }

  // Ledger and time as the network recorded them, not the local clock.
  const landed = await retry(() => server.transactions().transaction(hash!).call());
  const file = `snapshots/attested/${d.ledger}.json`;
  mkdirSync(path('snapshots/attested/'), { recursive: true });
  copyFileSync(path(LATEST), path(file));
  const rec: AttestationRecord = {
    network: 'testnet', account: kp.publicKey(), txHash: hash!, testnetLedger: landed.ledger_attr,
    submittedAt: landed.created_at, file, ledger: d.ledger, ledgerClosedAt: snap.ledgerClosedAt ?? null, sha256: sha,
    pools: d.pools.map(p => ({ id: p.id, sha256: p.hash.toString('hex') })),
  };
  writeFileSync(path(LOG), JSON.stringify([...readLog(), rec], null, 1) + '\n');
  console.log(`Attested snapshot of mainnet ledger ${d.ledger} (sha256 ${sha})`);
  console.log(`  testnet tx ${hash} in ledger ${rec.testnetLedger}`);
  console.log(`  ${explorer(hash)}`);
  console.log(`  copy: ${file}; record appended to ${LOG}`);
}

async function getJson(url: string) {
  return retry(async () => {
    const r = await fetch(url);
    if (r.status === 404) return null;
    if (!r.ok) throw new Error(`${url}: HTTP ${r.status}`);
    return r.json();
  });
}

async function verify() {
  const log = readLog();
  if (!log.length) throw new Error(`no attestations in ${LOG}`);
  let failed = 0;
  for (const a of log) {
    const problems: string[] = [];
    if (!existsSync(path(a.file))) problems.push(`missing file ${a.file}`);
    else {
      const d = digestSnapshot(readFileSync(path(a.file)));
      if (d.snapshot.toString('hex') !== a.sha256) problems.push(`${a.file} sha256 differs from the record`);
      const tx = await getJson(`${HORIZON}/transactions/${a.txHash}`);
      const ops = await getJson(`${HORIZON}/transactions/${a.txHash}/operations?limit=200`);
      if (!tx || !ops) problems.push(`transaction ${a.txHash} not found on ${HORIZON} (testnet may have been reset)`);
      else {
        if (tx.source_account !== a.account) problems.push(`transaction source is ${tx.source_account}, not ${a.account}`);
        problems.push(...verifyAttestation(d, tx, ops._embedded.records as HorizonOp[]));
      }
    }
    if (problems.length) failed++;
    console.log(`${problems.length ? 'FAIL' : 'OK  '}  ledger ${a.ledger}  ${a.file}  ${explorer(a.txHash)}`);
    for (const p of problems) console.log(`      ${p}`);
  }
  if (failed) process.exit(1);
}

const cmd = process.argv[2];
const run = { keygen, publish, verify }[cmd as 'keygen' | 'publish' | 'verify'];
if (!run) { console.error('usage: attest-cli.ts keygen | publish | verify'); process.exit(2); }
await run().catch(e => { console.error((e as Error).message); process.exit(1); });
