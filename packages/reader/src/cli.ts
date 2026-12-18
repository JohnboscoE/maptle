// `npm start` from the repo root.
//   npm start                    live mainnet scan → report → snapshots/latest.json
//   SNAPSHOT_ONLY=1 npm start    report from the bundled snapshot, no network
//   RPC_URL=... HORIZON_URL=...  override the public endpoints
// If the live scan fails (network), it falls back to the bundled snapshot and says so.
// If any live configuration scores CRITICAL or HIGH, the snapshot is NOT written
// (responsible disclosure, MAPTLE.md §14) and the exit code is 3.

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { liveChain, liveHorizon, DEFAULT_RPC, DEFAULT_HORIZON } from './source.ts';
import { scanAll, toJson, liveFindings, type Snapshot } from './scanall.ts';
import { formatReport, fromJson } from './report.ts';

const SNAPSHOT = new URL('../../../snapshots/latest.json', import.meta.url);
const snapshotPath = fileURLToPath(SNAPSHOT);

function fromSnapshot(why: string): Snapshot {
  if (!existsSync(SNAPSHOT)) {
    console.error(`${why}, and there is no snapshot at ${snapshotPath}.`);
    process.exit(1);
  }
  console.log(`${why}: showing the bundled snapshot ${snapshotPath}\n`);
  return fromJson(readFileSync(SNAPSHOT, 'utf8'));
}

let snap: Snapshot;
let live = false;
if (process.env.SNAPSHOT_ONLY === '1') {
  snap = fromSnapshot('SNAPSHOT_ONLY=1');
} else {
  const rpcUrl = process.env.RPC_URL || DEFAULT_RPC;
  const horizonUrl = process.env.HORIZON_URL || DEFAULT_HORIZON;
  console.log(`Scanning Stellar mainnet (RPC ${rpcUrl}, Horizon ${horizonUrl}). Takes about 40 seconds...\n`);
  try {
    snap = await scanAll(liveChain(rpcUrl), liveHorizon(horizonUrl));
    live = true;
  } catch (e) {
    snap = fromSnapshot(`Live scan failed (${(e as Error).message})`);
  }
}

console.log(formatReport(snap));

if (live) {
  if (liveFindings(snap).length) process.exit(3);
  mkdirSync(new URL('.', SNAPSHOT), { recursive: true });
  writeFileSync(SNAPSHOT, toJson(snap) + '\n');
  console.log(`\nSnapshot written: ${snapshotPath}`);
}
