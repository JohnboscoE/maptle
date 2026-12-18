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
    cap: capPercent(anchored) ?? capPercent(today), safeAnchored: anchored.safeUsd,
  };
}

/**
 * The deviation limit the table's anchored reading uses, in percent. The snapshot stores it only in
 * the assumption lines: "HYPOTHETICAL: guard anchored to an independent price at ±10% …" or
 * "wrapper max_dev 10% compares …". null when neither is found (then no number is shown).
 */
function capPercent(r: { assumptions: string[] }): number | null {
  for (const re of [/guard anchored[^%]*?at\s*[±+]?\s*(\d+(?:\.\d+)?)\s*%/i, /wrapper max_dev\s+(\d+(?:\.\d+)?)\s*%/i]) {
    for (const a of r.assumptions) {
      const m = re.exec(a);
      if (m) { const v = Number(m[1]); if (Number.isFinite(v) && v > 0) return v; }
    }
  }
  return null;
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
  const nextScene = useRef<gsap.core.Tween | null>(null);
  const [paused, setPaused] = useState(false);
  const pausedRef = useRef(false);
  const [reduced, setReduced] = useState(
    () => typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  useEffect(() => {
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const on = () => setReduced(mq.matches);
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, []);
  useEffect(() => () => { nextScene.current?.kill(); }, []);

  const capText = c && c.cap != null ? `+${c.cap}%` : null;
  const hyp = c?.scenario === 'what-if' ? ' (hypothetical)' : '';
  // Drawing only: a missing cap is drawn at a nominal height and not labelled with a number.
  const capY = BASE_Y - (BASE_Y - GAUGE_TOP) * Math.min(0.35, (c?.cap ?? 10) / 100);
  const captions: Record<Scene, string[]> = c ? {
    today: [
      `Buy every ${c.collateral} ask on the SDEX order book`,
      'The oracle records the inflated price two windows running. Its guard only compares each price with the previous one, so it passes',
      `The pool values the ${c.collateral} at that price and lends ${c.debt} against it`,
      `Spent ${money(c.cost)}, borrowed ${money(c.taken)}: critical`,
    ],
    anchored: [
      `Same attack, with a guard anchored to an independent price${capText ? ` (${capText} cap)` : ''}`,
      `The oracle price stops at the anchor's limit${capText ? ` (${capText})` : ''}, however many asks are bought`,
      `The attack gains nothing: OK. The pool could list up to ${typeof c.safeAnchored === 'number' ? money(c.safeAnchored) : 'any amount'}`,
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
      .set(counters, { spent: 0, taken: 0 }).set(q('.verdict'), { opacity: 0 })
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
    }
    t.to(q('.verdict'), { opacity: 1, duration: 0.4 }, '>');

    tl.current = t;
    if (reduced || pausedRef.current) { t.progress(1); paint(); setStep(captions[scene].length - 1); } else t.play(0);
  }, { dependencies: [scene, c?.cost, reduced], scope: root, revertOnUpdate: true });

  // Play today's guard, then the anchored version, once on load.
  const [autoplayed, setAutoplayed] = useState(false);
  useEffect(() => {
    if (autoplayed || reduced || scene !== 'today' || !tl.current) return;
    const t = tl.current;
    t.eventCallback('onComplete', () => {
      setAutoplayed(true);
      nextScene.current = gsap.delayedCall(2.2, () => setScene('anchored'));
      if (pausedRef.current) nextScene.current.pause();
    });
    return () => { t.eventCallback('onComplete', null); };
  }, [autoplayed, reduced, scene]);

  const choose = (s: Scene) => {
    nextScene.current?.kill(); nextScene.current = null;   // a click cancels the pending auto-switch
    setAutoplayed(true);
    pausedRef.current = false; setPaused(false);
    if (scene === s) tl.current?.play(0); else setScene(s);
  };
  const togglePause = () => {
    const next = !pausedRef.current;
    pausedRef.current = next; setPaused(next);
    const t = tl.current;
    if (next) { t?.pause(); nextScene.current?.pause(); }
    else if (t && t.progress() >= 1) { if (nextScene.current) nextScene.current.resume(); }
    else { t?.resume(); nextScene.current?.resume(); }
  };

  if (!c) return null;
  const lines = captions[scene];

  return (
    <div ref={root} className="w-full"
      role="group" aria-label={`${c.pair} in ${c.pool}${hyp}: with today's guard, ${money(c.cost)} of order-book buying lets an attacker borrow ${money(c.taken)}; with an anchored guard${capText ? ` (${capText} cap)` : ''} the same buying gains nothing.`}>
      <div className="flex flex-wrap gap-2" role="group" aria-label="Choose the oracle guard">
        {(['today', 'anchored'] as Scene[]).map(s => (
          <button
            key={s}
            type="button"
            aria-pressed={scene === s}
            onClick={() => choose(s)}
            className="rounded-md border border-border px-3 py-1.5 text-sm font-medium aria-pressed:border-foreground aria-pressed:bg-foreground aria-pressed:text-background"
          >
            {s === 'today' ? "Today's guard" : 'With an anchored guard'}
          </button>
        ))}
        {!reduced && (
          <button type="button" aria-pressed={paused} onClick={togglePause}
            className="ml-auto rounded-md border border-border px-3 py-1.5 text-sm font-medium">
            {paused ? 'Play animation' : 'Pause animation'}
          </button>
        )}
      </div>

      <ol className="mt-4 min-h-[5.5rem] space-y-1 text-[0.9375rem] leading-snug" aria-label="What happens">
        {lines.map((l, i) => (
          <li key={i} aria-current={i === step ? 'step' : undefined}
            className={`border-l-2 pl-2 ${i <= step ? 'border-foreground text-foreground' : 'border-transparent text-muted-foreground'}`}>
            {scene === 'today' && i < 3 ? `${i + 1}. ` : ''}{l}
          </li>
        ))}
      </ol>

      <svg viewBox="0 0 720 340" className="mt-3 w-full" aria-hidden="true" focusable="false">
        {/* Order book (shape illustrative) */}
        <line x1="20" x2="290" y1={BASE_Y} y2={BASE_Y} className="stroke-foreground" strokeWidth="1.5" />
        {LEVELS.map((l, i) => (
          <rect key={i} className="ask fill-tier-critical stroke-tier-critical" x={30 + i * 19} y={BASE_Y - l.h} width={l.w} height={l.h} strokeWidth="1.2" />
        ))}

        {/* Oracle */}
        <line x1="380" x2="380" y1={GAUGE_TOP} y2={BASE_Y} className="stroke-border" strokeWidth="6" strokeLinecap="round" />
        <g className="cap">
          <line x1="352" x2="408" y1={capY} y2={capY} className="stroke-tier-ok" strokeWidth="2" strokeDasharray="4 3" />
        </g>
        <g className="marker">
          <circle cx="380" cy={BASE_Y} r="9" className="fill-foreground" />
        </g>
        {[0, 1].map(i => (
          <rect key={i} className="window fill-foreground" x={336 + i * 48} y={BASE_Y + 14} width="40" height="18" rx="3" />
        ))}

        {/* Pool */}
        <rect x="490" y="150" width="210" height="36" rx="4" className="fill-none stroke-foreground" strokeWidth="1.5" />
        <rect className="borrow fill-tier-critical" x="490" y="150" width="210" height="36" rx="4" style={{ transformOrigin: '490px 168px' }} />
      </svg>

      <div className="mt-2 grid gap-3 text-sm sm:grid-cols-3">
        <p><span className="block font-semibold">SDEX asks, {c.collateral}/{c.debt}</span>
          <span className="text-muted-foreground">Shape illustrative. Line = fair price.</span></p>
        <p><span className="block font-semibold">Oracle price</span>
          <span className="text-muted-foreground">Two windows (squares) record the price.{' '}
            {scene === 'today' ? 'No ceiling on the level.' : capText ? `Dashed line: ${capText} cap.` : 'Dashed line: the anchored limit.'}</span></p>
        <p><span className="block font-semibold">{c.pool}</span>
          <span className="text-muted-foreground">
            {scene === 'anchored' && step >= 2 ? `Borrowed through the attack: ${money(0)}. ` : ''}{money(c.taken)} of {c.debt} available.</span></p>
      </div>

      <dl className="mt-2 grid grid-cols-2 gap-x-6 gap-y-1 sm:max-w-md">
        <div>
          <dt className="text-sm text-muted-foreground">Spent buying asks</dt>
          <dd className="type-wide text-2xl font-bold"><span ref={spent}>{money(0)}</span></dd>
        </div>
        <div>
          <dt className="text-sm text-muted-foreground">Borrowed against it</dt>
          <dd className="type-wide text-2xl font-bold"><span ref={taken}>{money(0)}</span></dd>
        </div>
      </dl>

      <p className="verdict mt-3 text-sm text-muted-foreground" style={{ opacity: 0 }}>
        {c.pair} in {c.pool}, {c.scenario === 'what-if' ? 'if listed' : 'listed'} at collateral factor {c.cFactor.toFixed(2)}{hyp}. Figures from the attested scan of
        mainnet ledger {snapshot.ledger.toLocaleString('en-US')}.
      </p>
    </div>
  );
}
