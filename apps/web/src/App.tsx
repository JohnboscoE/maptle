import { useEffect, useState } from 'react';
import { ExternalLink, FileCheck2, Info, Landmark, ShieldCheck } from 'lucide-react';
import { GlassSidebar, type SidebarGroup } from '@/components/ui/liquid-glass-expandable-sidebar';
import { cn } from '@/lib/utils';
import {
  snapshot, attestation, registry, lines, poolName, protocolLabel, isTemplar, isUsdc, poolStatus, usd, BINDING, short, explorer, type Line, type Pool, type Row,
} from './data';

import { AttackSequence } from './components/attack-sequence';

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
  const rows = lines(pool.id).filter(l => all || isUsdc(l.today.debt));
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
          {rows.map(({ key, today, anchored, check }: Line) => (
            <tr key={key} className="border-b border-border/70 align-baseline">
              <th scope="row" className="py-2.5 pr-4 font-semibold">{today.collateral.code} → {today.debt.code}</th>
              <td className="py-2.5 pr-4"><Scenario row={today} /></td>
              <td className="py-2.5 pr-4"><Tier row={today} /></td>
              <td className="py-2.5 pr-4">
                {check === 'none'
                  ? <span className="text-muted-foreground">No check to anchor</span>
                  : <Tier row={anchored} />}
              </td>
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

const NAV: SidebarGroup[] = [
  { id: 'scan', label: 'This scan', items: [{ id: 'overview', label: 'What MAPTLE checks', href: '#overview', icon: <Info /> }] },
  {
    id: 'pools', label: 'Pools',
    items: snapshot.pools.map(p => ({ id: `pool-${p.id}`, label: poolName(p), href: `#pool-${p.id}`, icon: <Landmark /> })),
  },
  { id: 'proof', label: 'Proof', items: [{ id: 'verify', label: 'Check the numbers', href: '#verify', icon: <ShieldCheck /> }] },
];
const SECTION_IDS = NAV.flatMap(g => g.items.map(i => i.id));

/** The section nearest the top of the viewport, for the sidebar's highlight. */
function useSectionInView(ids: string[]) {
  const [active, setActive] = useState<string>();
  useEffect(() => {
    const els = ids.map(id => document.getElementById(id)).filter((e): e is HTMLElement => !!e);
    const seen = new Map<string, boolean>();
    const observer = new IntersectionObserver(entries => {
      for (const e of entries) seen.set(e.target.id, e.isIntersecting);
      const first = ids.find(id => seen.get(id));
      if (first) setActive(first);
    }, { rootMargin: '-15% 0px -55% 0px' });
    els.forEach(el => observer.observe(el));
    return () => observer.disconnect();
  }, [ids]);
  return active;
}

const wide = () => typeof window !== 'undefined' && window.matchMedia('(min-width: 1024px)').matches;

export default function App() {
  const [all, setAll] = useState(false);
  const active = useSectionInView(SECTION_IDS);
  return (
    <div className="min-h-svh bg-background text-foreground">
      <section aria-labelledby="landing-title" className="border-b border-border">
        <div className="mx-auto grid max-w-7xl items-center gap-10 px-5 py-14 sm:px-8 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:py-20">
          <div className="max-w-[44ch]">
            <h1 id="landing-title" className="type-wide text-4xl font-extrabold leading-[1.05] tracking-tight sm:text-5xl">
              How much collateral can a Stellar lending pool safely accept?
            </h1>
            <p className="mt-6 text-lg leading-relaxed">
              MAPTLE prices this attack for every collateral in the Blend and Templar Precept pools it finds:
              what it costs to push the oracle price, and what a borrower could take out once it moves.
            </p>
            <div className="mt-8 flex flex-wrap gap-3">
              <a href="#pools" className="rounded-md bg-foreground px-4 py-2.5 font-semibold text-background hover:bg-foreground/90">See the pools</a>
              <a href="#verify" className="rounded-md border border-foreground px-4 py-2.5 font-semibold hover:bg-card">Check the numbers</a>
            </div>
          </div>
          <AttackSequence />
        </div>
      </section>

      <div className="mx-auto flex max-w-7xl gap-6 px-3 sm:gap-10 sm:px-6">
      <aside className="sticky top-4 z-10 mt-14 self-start">
        <GlassSidebar
          brand={{ name: 'MAPTLE', caption: 'Stellar lending risk', mark: <span className="type-wide text-sm font-extrabold">M</span> }}
          groups={NAV}
          activeId={active}
          defaultExpanded={wide()}
          label="Page sections"
          searchPlaceholder="Find a pool"
          style={{ ['--gn-sidebar-inset' as string]: '32px' }}
          footer={{
            label: 'Attested scan', caption: `Ledger ${snapshot.ledger.toLocaleString('en-US')}`,
            href: explorer.testnetTx(attestation.txHash), avatar: <FileCheck2 />,
          }}
        />
      </aside>

      <main className="min-w-0 flex-1 pb-24 pt-14">
        <header id="overview" className="max-w-[68ch] scroll-mt-6">
          <h2 className="type-wide text-2xl font-bold">What MAPTLE checks</h2>
          <p className="mt-4 text-lg leading-relaxed">
            Lending pools on Blend and Templar Precept value collateral with an oracle price. MAPTLE reads each
            pool, its oracle and the asset's order book on the Stellar DEX, and finds the most collateral a pool
            can accept: before pushing the price up costs less than what a borrower could take out, and before
            liquidators would run out of buyers.
          </p>
          <p className="mt-4 leading-relaxed text-muted-foreground">
            Scan of Stellar mainnet ledger {snapshot.ledger.toLocaleString('en-US')}
            {closed && <>, closed {closed}</>}. {snapshot.pools.length} pools, found through Blend's backstop
            reward zones and published pool list, and Templar's deployment registry.
          </p>
        </header>

        <div className="mt-12 flex flex-wrap items-center justify-between gap-4 border-b-2 border-foreground pb-3">
          <h2 id="pools" className="type-wide scroll-mt-6 text-2xl font-bold">Pools</h2>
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
          <section key={pool.id} id={`pool-${pool.id}`} aria-labelledby={`pool-title-${pool.id}`} className="mt-10 scroll-mt-6">
            <div className="mb-3 flex flex-wrap items-baseline gap-x-4 gap-y-1">
              <h3 id={`pool-title-${pool.id}`} className="text-xl font-bold">{poolName(pool)}</h3>
              <span className="text-sm text-muted-foreground">{protocolLabel(pool)}, {poolStatus(pool.status).toLowerCase()}</span>
              <a href={explorer.mainnetContract(pool.id)} className="inline-flex items-center gap-1 text-sm underline decoration-border underline-offset-4 hover:decoration-foreground">
                {short(pool.id)} <ExternalLink aria-hidden className="size-3.5" /><span className="sr-only">(opens Stellar Expert)</span>
              </a>
            </div>
            {isTemplar(pool) && (
              <p className="mb-3 max-w-[72ch] text-sm leading-relaxed text-muted-foreground">
                This pool's oracle prices from off-chain feeds, so trades on the Stellar DEX can't move it and the
                manipulation check doesn't apply. The safe size here is the liquidation limit only: how much
                collateral the DEX's resting bids could absorb. Liquidators may have other ways to sell, such as
                redeeming with the issuer, which MAPTLE doesn't measure.
              </p>
            )}
            <PoolTable pool={pool} all={all} />
          </section>
        ))}

        <p className="mt-8 max-w-[72ch] text-sm leading-relaxed text-muted-foreground">
          Where an asset has a deviation check today, the oracle compares each price with the previous one,
          so the check limits how fast a price moves, not how far. An anchored guard would compare each price
          with an independent one, at the same limit; no deployed pool has one yet. Where the oracle has no
          deviation check for an asset, there is nothing to anchor: the pool would first need to add a check,
          so those rows say "No check to anchor" instead of a rating. "What if" rows are hypothetical: the
          pool does not list the asset at that factor.
        </p>

        <section id="verify" aria-labelledby="verify-title" className="mt-16 max-w-[72ch] scroll-mt-6">
          <h2 id="verify-title" className="type-wide border-b-2 border-foreground pb-3 text-2xl font-bold">Check these numbers yourself</h2>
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
            {registry && <>
              <dt className="text-muted-foreground">Registry contract</dt>
              <dd>
                <a href={explorer.testnetContract(registry.contractId)} className="inline-flex items-center gap-1 break-all underline decoration-border underline-offset-4 hover:decoration-foreground">
                  {short(registry.contractId)} <ExternalLink aria-hidden className="size-3.5" />
                </a>
              </dd>
            </>}
          </dl>
          {registry && (
            <p className="mt-5 leading-relaxed">
              Every row above is also stored in the registry contract on testnet, stamped with the same SHA-256,
              so other contracts and apps can read a pool's limits on chain with <code className="rounded bg-muted px-1.5 py-0.5">get_current</code>.
            </p>
          )}
          <p className="mt-5 leading-relaxed">
            From a clone of the repository, <code className="rounded bg-muted px-1.5 py-0.5">npm run verify</code> recomputes
            every hash and compares it with the transaction{registry && <>, and <code className="rounded bg-muted px-1.5 py-0.5">npm run registry:verify</code> reads
            every record back from the contract</>}.
          </p>
        </section>
      </main>
      </div>
    </div>
  );
}
