import { useState } from 'react';
import { ExternalLink } from 'lucide-react';
import { SliderRevolutionHero, CYMATIC_DEMO_KEY } from '@/components/ui/cymatic-particle-hero';
import { cn } from '@/lib/utils';
import {
  snapshot, attestation, lines, poolName, poolStatus, usd, BINDING, short, explorer, type Line, type Pool, type Row,
} from './data';

// Your own module's key (see the top of cymatic-particle-hero.tsx). Until it is set, the hero plays
// Slider Revolution's demo module, whose words are theirs, not MAPTLE's.
const HERO_KEY = import.meta.env.VITE_SR_EMBED_KEY || CYMATIC_DEMO_KEY;

const TIER: Record<string, { label: string; dot: string }> = {
  CRITICAL: { label: 'Critical', dot: 'bg-tier-critical' },
  HIGH: { label: 'High', dot: 'bg-tier-high' },
  WATCH: { label: 'Watch', dot: 'bg-tier-watch' },
  OK: { label: 'OK', dot: 'bg-tier-ok' },
};

function Tier({ row }: { row: Row }) {
  if (row.tier === 'n/a') {
    return (
      <span className="text-muted-foreground" title="This pool's oracle does not price the asset from SDEX trades, so buying up the order book does not move it.">
        Not scored
      </span>
    );
  }
  const t = TIER[row.tier] ?? { label: row.tier, dot: 'bg-muted-foreground' };
  return (
    <span className="inline-flex items-center gap-2">
      <span aria-hidden className={cn('size-2.5 rounded-full', t.dot)} />
      {t.label}
    </span>
  );
}

function Scenario({ row }: { row: Row }) {
  const c = `c ${row.cFactor.toFixed(2)}`;
  return row.scenario === 'actual'
    ? <span>As listed <span className="text-muted-foreground">({c})</span></span>
    : <span>What if listed <span className="text-muted-foreground">({c}, hypothetical)</span></span>;
}

function PoolTable({ pool, all }: { pool: Pool; all: boolean }) {
  const rows = lines(pool.id).filter(l => all || l.today.debt.code === 'USDC');
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[760px] border-collapse text-left text-[0.9375rem]">
        <thead className="text-sm text-muted-foreground">
          <tr className="border-b border-border">
            <th scope="col" className="py-2 pr-4 font-medium">Collateral → borrowed</th>
            <th scope="col" className="py-2 pr-4 font-medium">Listing</th>
            <th scope="col" className="py-2 pr-4 font-medium">Today's oracle guard</th>
            <th scope="col" className="py-2 pr-4 font-medium">With an anchored guard</th>
            <th scope="col" className="py-2 pr-4 text-right font-medium">Safe size today</th>
            <th scope="col" className="py-2 font-medium">Limited by</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(({ key, today, anchored }: Line) => (
            <tr key={key} className="border-b border-border/70 align-baseline">
              <th scope="row" className="py-2.5 pr-4 font-semibold">{today.collateral.code} → {today.debt.code}</th>
              <td className="py-2.5 pr-4"><Scenario row={today} /></td>
              <td className="py-2.5 pr-4"><Tier row={today} /></td>
              <td className="py-2.5 pr-4"><Tier row={anchored} /></td>
              <td className="py-2.5 pr-4 text-right">{usd(today.safeUsd)}</td>
              <td className="py-2.5">{BINDING[today.binding]}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

const closed = snapshot.ledgerClosedAt
  ? new Date(snapshot.ledgerClosedAt).toLocaleString('en-GB', { dateStyle: 'long', timeStyle: 'short', timeZone: 'UTC' }) + ' UTC'
  : null;

export default function App() {
  const [all, setAll] = useState(false);
  return (
    <div className="min-h-svh bg-background text-foreground">
      <SliderRevolutionHero embedKey={HERO_KEY} ariaLabel="Animated particle sculpture" placeholderClassName="h-[60svh] min-h-[420px]" />

      <main className="mx-auto max-w-6xl px-5 pb-24 pt-14 sm:px-8">
        <header className="max-w-[68ch]">
          <h1 className="type-wide text-4xl font-extrabold leading-[1.05] tracking-tight sm:text-5xl">
            How much collateral can a Stellar lending pool safely accept?
          </h1>
          <p className="mt-6 text-lg leading-relaxed">
            Blend pools value collateral with an oracle price. MAPTLE reads each pool and the live order book
            behind its oracle, and finds the most collateral a pool can accept before pushing the price up
            costs less than what a borrower could take out.
          </p>
          <p className="mt-4 leading-relaxed text-muted-foreground">
            Scan of Stellar mainnet ledger {snapshot.ledger.toLocaleString('en-US')}
            {closed && <>, closed {closed}</>}. {snapshot.pools.length} pools, found through Blend's backstop
            reward zones and its published pool list.
          </p>
        </header>

        <div className="mt-12 flex flex-wrap items-center justify-between gap-4 border-b-2 border-foreground pb-3">
          <h2 className="type-wide text-2xl font-bold">Pools</h2>
          <button
            type="button"
            onClick={() => setAll(a => !a)}
            aria-pressed={all}
            className="rounded-md border border-border bg-card px-3 py-1.5 text-sm font-medium hover:border-foreground"
          >
            {all ? 'Show USDC borrowing only' : 'Show every borrowed asset'}
          </button>
        </div>

        {snapshot.pools.map(pool => (
          <section key={pool.id} aria-labelledby={`pool-${pool.id}`} className="mt-10">
            <div className="mb-3 flex flex-wrap items-baseline gap-x-4 gap-y-1">
              <h3 id={`pool-${pool.id}`} className="text-xl font-bold">{poolName(pool)}</h3>
              <span className="text-sm text-muted-foreground">Blend {pool.version}, {poolStatus(pool.status).toLowerCase()}</span>
              <a href={explorer.mainnetContract(pool.id)} className="inline-flex items-center gap-1 text-sm underline decoration-border underline-offset-4 hover:decoration-foreground">
                {short(pool.id)} <ExternalLink aria-hidden className="size-3.5" /><span className="sr-only">(opens Stellar Expert)</span>
              </a>
            </div>
            <PoolTable pool={pool} all={all} />
          </section>
        ))}

        <p className="mt-8 max-w-[72ch] text-sm leading-relaxed text-muted-foreground">
          Today's oracle guard compares each price with the previous one, so it limits how fast a price
          moves, not how far. An anchored guard compares it with an independent price; no deployed pool has
          one yet. "What if" rows are hypothetical: the pool does not list the asset at that factor.
        </p>

        <section aria-labelledby="verify" className="mt-16 max-w-[72ch]">
          <h2 id="verify" className="type-wide border-b-2 border-foreground pb-3 text-2xl font-bold">Check these numbers yourself</h2>
          <p className="mt-5 leading-relaxed">
            The scan file's SHA-256 is written to the Stellar testnet, so anyone can confirm it has not
            changed since it was published.
          </p>
          <dl className="mt-5 grid gap-x-6 gap-y-3 sm:grid-cols-[max-content_1fr]">
            <dt className="text-muted-foreground">Testnet transaction</dt>
            <dd>
              <a href={explorer.testnetTx(attestation.txHash)} className="inline-flex items-center gap-1 break-all underline decoration-border underline-offset-4 hover:decoration-foreground">
                {short(attestation.txHash)} <ExternalLink aria-hidden className="size-3.5" />
              </a>
            </dd>
            <dt className="text-muted-foreground">Scan file</dt>
            <dd className="break-all">{attestation.file}</dd>
            <dt className="text-muted-foreground">SHA-256</dt>
            <dd className="break-all">{attestation.sha256}</dd>
          </dl>
          <p className="mt-5 leading-relaxed">
            From a clone of the repository, <code className="rounded bg-muted px-1.5 py-0.5">npm run verify</code> recomputes
            every hash and compares it with the transaction.
          </p>
        </section>
      </main>
    </div>
  );
}
