// Browser version of `npm run verify` (packages/reader/src/attest.ts). No imports, so it also runs in Node.
// poolSection must match attest.ts byte for byte: same keys, same order, compact JSON.

const HORIZON = 'https://horizon-testnet.stellar.org';

export interface CheckResult { title: string; ok: boolean; detail: string }
export interface VerifyOutput { checks: CheckResult[]; ledger?: number; closedAt?: string }

const hex = (b: ArrayBuffer | Uint8Array) => [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join('');
const sha256Hex = async (b: Uint8Array) => hex(await crypto.subtle.digest('SHA-256', b as BufferSource));
const b64 = (s: string) => Uint8Array.from(atob(s), c => c.charCodeAt(0));

/** Same as poolSection in packages/reader/src/attest.ts. */
export function poolSection(snap: any, poolId: string): string {
  return JSON.stringify({
    ledger: snap.ledger,
    pool: snap.pools.find((p: any) => p.id === poolId),
    results: snap.results.filter((r: any) => r.pool === poolId),
    skipped: snap.skipped.filter((s: any) => s.pool === poolId),
  });
}

async function horizon(path: string): Promise<any> {
  let res: Response;
  try { res = await fetch(`${HORIZON}${path}`); }
  catch (e) { throw new Error(`Could not reach Horizon testnet: ${e instanceof Error ? e.message : String(e)}`); }
  if (!res.ok) throw new Error(`Could not reach Horizon testnet: HTTP ${res.status} for ${path}`);
  return res.json();
}

export async function verifyAttestation(a: { fileUrl: string; txHash: string; account: string; sha256: string }): Promise<VerifyOutput> {
  const checks: CheckResult[] = [];

  // 1. Hash the exact bytes of the published file.
  let bytes: Uint8Array;
  try {
    const res = await fetch(a.fileUrl);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    bytes = new Uint8Array(await res.arrayBuffer());
  } catch (e) {
    throw new Error(`Could not load the scan file: ${e instanceof Error ? e.message : String(e)}`);
  }
  const computed = await sha256Hex(bytes);
  checks.push({
    title: 'Scan file hash matches the published SHA-256',
    ok: computed === a.sha256,
    detail: `Computed ${computed} from ${bytes.length.toLocaleString('en-US')} bytes. Published ${a.sha256}.`,
  });

  // 2. The transaction on Horizon testnet.
  const tx = await horizon(`/transactions/${a.txHash}`);
  const memo = tx.memo_type === 'hash' && tx.memo ? hex(b64(tx.memo)) : null;
  checks.push({
    title: 'Transaction succeeded and its memo equals the computed hash',
    ok: tx.successful === true && memo === computed,
    detail: `successful: ${tx.successful}. memo type: ${tx.memo_type}. memo: ${memo ?? 'none'}. computed: ${computed}.`,
  });
  checks.push({
    title: 'Transaction was sent by the attestation account',
    ok: tx.source_account === a.account,
    detail: `Source account ${tx.source_account}. Expected ${a.account}.`,
  });

  // 3. One hash per pool, recomputed from the file's own JSON.
  const snap = JSON.parse(new TextDecoder().decode(bytes));
  const opsRes = await horizon(`/transactions/${a.txHash}/operations?limit=200`);
  const ops: any[] = opsRes._embedded?.records ?? [];
  const data = new Map<string, string>(ops.filter(o => o.type === 'manage_data' && o.name)
    .map(o => [o.name, o.value ? hex(b64(o.value)) : '']));
  const enc = new TextEncoder();
  let matched = 0;
  const bad: string[] = [];
  for (const p of snap.pools as { id: string }[]) {
    const h = await sha256Hex(enc.encode(poolSection(snap, p.id)));
    if (data.get(p.id) === h) matched++; else bad.push(`${p.id} computed ${h} on chain ${data.get(p.id) ?? 'missing'}`);
  }
  const n = snap.pools.length;
  checks.push({
    title: `${matched} of ${n} pool hashes match`,
    ok: matched === n && n > 0,
    detail: bad.length ? bad.join('; ') : `Each pool's section of the file, hashed in the browser, equals the manage_data entry named after the pool.`,
  });

  // The ledger-of-scan entry too, as verify does.
  const ledgerOnChain = data.get('maptle:ledger');
  const ledgerHex = hex(enc.encode(String(snap.ledger)));
  checks.push({
    title: 'Mainnet ledger of the scan matches the transaction',
    ok: ledgerOnChain === ledgerHex,
    detail: `File says mainnet ledger ${snap.ledger}.`,
  });

  // 4. Where it landed.
  let closedAt: string | undefined;
  try { closedAt = (await horizon(`/ledgers/${tx.ledger}`)).closed_at; } catch { closedAt = tx.created_at; }
  return { checks, ledger: tx.ledger, closedAt: closedAt ?? tx.created_at };
}
