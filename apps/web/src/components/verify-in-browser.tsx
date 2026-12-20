import { useState } from 'react';
import { ExternalLink } from 'lucide-react';
import { attestation, explorer, short } from '@/data';
import { verifyAttestation, type CheckResult } from '@/lib/verify';

// Lazy and raw: ?url makes Vite copy each attested file unchanged, so the bytes fetched are the bytes published.
const urls = import.meta.glob('../../../../snapshots/attested/*.json', { query: '?url', import: 'default' }) as Record<string, () => Promise<string>>;

type State =
  | { phase: 'idle' }
  | { phase: 'running' }
  | { phase: 'done'; checks: CheckResult[]; ledger?: number; closedAt?: string }
  | { phase: 'error'; message: string };

export function VerifyInBrowser() {
  const [state, setState] = useState<State>({ phase: 'idle' });

  async function run() {
    setState({ phase: 'running' });
    try {
      const key = Object.keys(urls).find(p => p.endsWith(`/${attestation.ledger}.json`));
      if (!key) throw new Error(`attested file ${attestation.file} is not part of this build`);
      const url = await urls[key]();
      const out = await verifyAttestation({
        fileUrl: url,
        txHash: attestation.txHash,
        account: attestation.account,
        sha256: attestation.sha256,
      });
      setState({ phase: 'done', ...out });
    } catch (e) {
      setState({ phase: 'error', message: e instanceof Error ? e.message : String(e) });
    }
  }

  return (
    <div className="mt-6">
      <button
        type="button"
        onClick={run}
        disabled={state.phase === 'running'}
        className="rounded-md border-2 border-foreground px-4 py-2 font-semibold hover:bg-foreground hover:text-background focus-visible:outline-2 focus-visible:outline-offset-2 disabled:opacity-60"
      >
        {state.phase === 'running' ? 'Checking…' : 'Verify in your browser'}
      </button>
      <div aria-live="polite" className="mt-4">
        {state.phase === 'running' && <p className="text-muted-foreground">Fetching the scan file and the transaction from Horizon testnet…</p>}
        {state.phase === 'error' && <p role="alert" className="font-semibold">{state.message}</p>}
        {state.phase === 'done' && (
          <>
            <ul className="space-y-4">
              {state.checks.map(c => (
                <li key={c.title}>
                  <p className="font-semibold">
                    <span aria-hidden>{c.ok ? '✓ ' : '✗ '}</span>
                    <span className="sr-only">{c.ok ? 'Passed: ' : 'Failed: '}</span>{c.title}
                  </p>
                  <p className="mt-1 break-all text-sm text-muted-foreground">{c.detail}</p>
                </li>
              ))}
            </ul>
            {state.ledger != null && (
              <p className="mt-4 text-sm">
                Recorded in testnet ledger {state.ledger.toLocaleString('en-US')}, closed {state.closedAt}.{' '}
                <a href={explorer.testnetTx(attestation.txHash)} className="inline-flex items-center gap-1 underline decoration-border underline-offset-4 hover:decoration-foreground">
                  View {short(attestation.txHash)} on Stellar Expert <ExternalLink aria-hidden className="size-3.5" /><span className="sr-only">(opens in a new tab)</span>
                </a>
              </p>
            )}
          </>
        )}
      </div>
    </div>
  );
}
