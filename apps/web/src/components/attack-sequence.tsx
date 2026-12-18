// Landing animation: the attack MAPTLE prices, played on one real reserve from the attested scan.
// Scene "today": buy the SDEX asks → the oracle reads the inflated price for two windows (a guard
// that only compares with the previous window lets it through) → the pool lends against it.
// Scene "anchored": the same attack with a guard anchored to an independent price.
// Numbers come from the snapshot; the order book's shape is illustrative (the snapshot keeps
// totals, not levels).

import { useEffect, useMemo, useRef, useState } from 'react';
import { gsap } from 'gsap';
import { useGSAP } from '@gsap/react';
import { snapshot, poolName, usd, deviationCheck, isUsdc, type Row } from '../data';

gsap.registerPlugin(useGSAP);

type Scene = 'today' | 'anchored';

/**
 * The showcase: among critical pairs borrowing USDC (plainest to read), the best return on the attack.
 * Only assets whose oracle has a deviation check: without one there is nothing to anchor, so the
 * anchored scene would not be what the scan modelled.
 */
function pickCase() {
  const rows = snapshot.results;
  const ratio = (r: any) => r.extractableUsd / Math.max(r.costUsd, 1);
  const today = rows
    .filter(r => r.guardTarget === 'self' && r.tier === 'CRITICAL' && isUsdc(r.debt)
      && typeof (r as any).extractableUsd === 'number' && deviationCheck(r) !== 'none')
    .sort((a, b) => ratio(b) - ratio(a))[0] as (Row & Record<string, any>) | undefined;
  if (!today) return null;
  const anchored = rows.find(r => r.guardTarget === 'anchored' && r.pool === today.pool && r.scenario === today.scenario
    && r.collateral.sac === today.collateral.sac && r.debt.sac === today.debt.sac) as (Row & Record<string, any>) | undefined;
  const pool = snapshot.pools.find(p => p.id === today.pool);
  if (!anchored || !pool) return null;
  return {
    pair: `${today.collateral.code} → ${today.debt.code}`, collateral: today.collateral.code, debt: today.debt.code,
    pool: poolName(pool), cFactor: today.cFactor, scenario: today.scenario,
    cost: today.costUsd as number, taken: today.extractableUsd as number,
    cap: anchored.safeAnchoredCap as number, safeAnchored: anchored.safeUsd,
  };
}

// Illustrative ask ladder: amount per level and price above fair, rising.
const LEVELS = Array.from({ length: 13 }, (_, i) => ({ h: 14 + i * i * 1.25 + i * 6, w: 14 }));
const BASE_Y = 292;           // fair price line in the diagram
const GAUGE_TOP = 52;         // top of the oracle gauge = "no ceiling"
const money = (v: number) => usd(v);

export function AttackSequence() {
  const c = useMemo(pickCase, []);
  const [scene, setScene] = useState<Scene>('today');
  const [step, setStep] = useState(0);
  const root = useRef<HTMLDivElement>(null);
  const spent = useRef<HTMLSpanElement>(null);
  const taken = useRef<HTMLSpanElement>(null);
  const tl = useRef<gsap.core.Timeline | null>(null);
  const reduced = typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  const capY = c ? BASE_Y - (BASE_Y - GAUGE_TOP) * Math.min(0.35, c.cap) : BASE_Y;
  const captions: Record<Scene, string[]> = c ? {
    today: [
      `Buy every ${c.collateral} ask on the SDEX order book`,
      'The oracle records the inflated price two windows running. Its guard only compares each price with the previous one, so it passes',
      `The pool values the ${c.collateral} at that price and lends ${c.debt} against it`,
      `Spent ${money(c.cost)}, borrowed ${money(c.taken)}: critical`,
    ],
    anchored: [
      `Same attack, with a guard anchored to an independent price (±${Math.round(c.cap * 100)}%)`,
      'The oracle price stops at the cap, however many asks are bought',
      `Nothing to borrow against: OK. The pool could list up to ${typeof c.safeAnchored === 'number' ? money(c.safeAnchored) : 'any amount'}`,
    ],
  } : { today: [], anchored: [] };

  useGSAP(() => {
    if (!c || !root.current) return;
    const q = gsap.utils.selector(root);
    const counters = { spent: 0, taken: 0 };
    const paint = () => {
      if (spent.current) spent.current.textContent = money(counters.spent);
      if (taken.current) taken.current.textContent = money(counters.taken);
    };
    tl.current?.kill();
    const t = gsap.timeline({ paused: true, defaults: { ease: 'power2.inOut' }, onUpdate: paint });

    // Reset
    t.set(q('.ask'), { fillOpacity: 1, strokeOpacity: 0 })
      .set(q('.marker'), { y: 0 }).set(q('.window'), { fillOpacity: 0.12 })
      .set(q('.borrow'), { scaleX: 0 }).set(q('.cap'), { opacity: scene === 'anchored' ? 1 : 0 })
      .set(counters, { spent: 0, taken: 0 }).set(q('.verdict'), { opacity: 0 }).set(q('.borrow-empty'), { opacity: 0 })
      .call(() => setStep(0));

    const climb = scene === 'today' ? GAUGE_TOP - BASE_Y : capY - BASE_Y;
    // 1. Buy the asks, lowest price first
    t.to(q('.ask'), { fillOpacity: 0.08, strokeOpacity: 1, duration: 0.18, stagger: 0.16, ease: 'none' }, 0.4)
      .to(counters, { spent: c.cost, duration: 13 * 0.16 + 0.2, ease: 'none' }, 0.4)
      .to(q('.marker'), { y: climb, duration: 13 * 0.16 + 0.2, ease: 'power1.in' }, 0.4);
    // 2. Two oracle windows record it
    t.call(() => setStep(1), [], '>')
      .to(q('.window'), { fillOpacity: scene === 'today' ? 1 : 0.35, duration: 0.35, stagger: 0.6 }, '>');
    // 3. The pool lends (or doesn't)
    t.call(() => setStep(2), [], '>+0.3');
    if (scene === 'today') {
      t.to(q('.borrow'), { scaleX: 1, duration: 1.6, ease: 'power2.out' }, '>')
        .to(counters, { taken: c.taken, duration: 1.6, ease: 'power2.out' }, '<')
        .call(() => setStep(3), [], '>+0.2');
    } else {
      t.to(q('.borrow-empty'), { opacity: 1, duration: 0.4 }, '>');
    }
    t.to(q('.verdict'), { opacity: 1, duration: 0.4 }, '>');

    tl.current = t;
    if (reduced) { t.progress(1); paint(); setStep(captions[scene].length - 1); } else t.play(0);
  }, { dependencies: [scene, c?.cost], scope: root, revertOnUpdate: true });

  // Play today's guard, then the anchored version, once on load.
  const [autoplayed, setAutoplayed] = useState(false);
  useEffect(() => {
    if (autoplayed || reduced || scene !== 'today' || !tl.current) return;
    const t = tl.current;
    t.eventCallback('onComplete', () => { setAutoplayed(true); gsap.delayedCall(2.2, () => setScene('anchored')); });
    return () => { t.eventCallback('onComplete', null); };
  }, [autoplayed, reduced, scene]);

  if (!c) return null;
  const lines = captions[scene];

  return (
    <div ref={root} className="w-full">
      <div className="flex flex-wrap gap-2" role="group" aria-label="Choose the oracle guard">
        {(['today', 'anchored'] as Scene[]).map(s => (
          <button
            key={s}
            type="button"
            aria-pressed={scene === s}
            onClick={() => { setAutoplayed(true); if (scene === s) tl.current?.play(0); else setScene(s); }}
            className="rounded-md border border-border px-3 py-1.5 text-sm font-medium aria-pressed:border-foreground aria-pressed:bg-foreground aria-pressed:text-background"
          >
            {s === 'today' ? "Today's guard" : 'With an anchored guard'}
          </button>
        ))}
      </div>

      <ol className="mt-4 min-h-[5.5rem] space-y-1 text-[0.9375rem] leading-snug" aria-label="What happens">
        {lines.map((l, i) => (
          <li key={i} className={i <= step ? 'text-foreground' : 'text-muted-foreground/50'}>
            {scene === 'today' && i < 3 ? `${i + 1}. ` : ''}{l}
          </li>
        ))}
      </ol>

      <svg viewBox="0 0 720 340" className="mt-3 w-full" role="img"
        aria-label={`${c.pair} in ${c.pool}: with today's guard, ${money(c.cost)} of order-book buying lets an attacker borrow ${money(c.taken)}; with an anchored guard the price is capped and nothing can be borrowed.`}>
        {/* Order book */}
        <text x="24" y="28" className="fill-foreground text-[13px] font-semibold">SDEX asks, {c.collateral}/{c.debt}</text>
        <text x="24" y="44" className="fill-muted-foreground text-[11px]">shape illustrative</text>
        <line x1="20" x2="290" y1={BASE_Y} y2={BASE_Y} className="stroke-foreground" strokeWidth="1.5" />
        <text x="24" y={BASE_Y + 18} className="fill-muted-foreground text-[11px]">fair price</text>
        {LEVELS.map((l, i) => (
          <rect key={i} className="ask fill-tier-critical stroke-tier-critical" x={30 + i * 19} y={BASE_Y - l.h} width={l.w} height={l.h} strokeWidth="1.2" />
        ))}

        {/* Oracle */}
        <text x="340" y="28" className="fill-foreground text-[13px] font-semibold">Oracle price</text>
        <line x1="380" x2="380" y1={GAUGE_TOP} y2={BASE_Y} className="stroke-border" strokeWidth="6" strokeLinecap="round" />
        <g className="cap">
          <line x1="352" x2="408" y1={capY} y2={capY} className="stroke-tier-ok" strokeWidth="2" strokeDasharray="4 3" />
          <text x="414" y={capY + 4} className="fill-tier-ok text-[11px] font-semibold">+{Math.round(c.cap * 100)}% cap</text>
        </g>
        <text x="392" y={GAUGE_TOP + 4} className="fill-muted-foreground text-[11px]">no ceiling</text>
        <g className="marker">
          <circle cx="380" cy={BASE_Y} r="9" className="fill-foreground" />
        </g>
        {[0, 1].map(i => (
          <g key={i}>
            <rect className="window fill-foreground" x={336 + i * 48} y={BASE_Y + 14} width="40" height="18" rx="3" />
            <text x={356 + i * 48} y={BASE_Y + 46} textAnchor="middle" className="fill-muted-foreground text-[10px]">window {i + 1}</text>
          </g>
        ))}

        {/* Pool */}
        <text x="490" y="28" className="fill-foreground text-[13px] font-semibold">{c.pool}</text>
        <text x="490" y="44" className="fill-muted-foreground text-[11px]">{c.debt} it can lend</text>
        <rect x="490" y="150" width="210" height="36" rx="4" className="fill-none stroke-foreground" strokeWidth="1.5" />
        <rect className="borrow fill-tier-critical" x="490" y="150" width="210" height="36" rx="4" style={{ transformOrigin: '490px 168px' }} />
        <text className="borrow-empty fill-tier-ok text-[12px] font-semibold" x="595" y="173" textAnchor="middle" opacity="0">nothing borrowed</text>
        <text x="490" y="210" className="fill-muted-foreground text-[11px]">{money(c.taken)} available</text>
      </svg>

      <dl className="mt-2 grid grid-cols-2 gap-x-6 gap-y-1 sm:max-w-md">
        <dt className="text-sm text-muted-foreground">Spent buying asks</dt>
        <dt className="text-sm text-muted-foreground">Borrowed against it</dt>
        <dd className="type-wide text-2xl font-bold"><span ref={spent}>{money(0)}</span></dd>
        <dd className="type-wide text-2xl font-bold"><span ref={taken}>{money(0)}</span></dd>
      </dl>

      <p className="verdict mt-3 text-sm text-muted-foreground" style={{ opacity: 0 }}>
        {c.pair} in {c.pool}, if listed at c {c.cFactor.toFixed(2)} (hypothetical). Figures from the attested scan of
        mainnet ledger {snapshot.ledger.toLocaleString('en-US')}.
      </p>
    </div>
  );
}
