"use client";

/**
 * Cymatic Particle Hero, a Slider Revolution Anywhere module in a React component.
 *
 * About the demo key: CYMATIC_DEMO_KEY plays a module on Slider Revolution's own demo account,
 * so the preview works as soon as you paste it. It is ours, not yours: we may change or replace
 * it, and it pauses everywhere once the demo account passes its monthly view limit.
 *
 * Your own module, free:
 *   1. Open this template and sign up with your e-mail. The same template is copied into your
 *      new free account and opens in the editor:
 *      https://anywhere.sliderrevolution.com/templates/cymatic-3d-particle-morphing-hero?utm_source=21st.dev&utm_medium=component&utm_campaign=own-module&utm_content=hero
 *   2. Change the words, colours and pictures, then click Publish and copy the key under Embed (ek_...).
 *   3. Pass it: <SliderRevolutionHero embedKey="ek_your_key" />
 */

import { useEffect, useRef, useState } from "react";

/** The key of the demo module on Slider Revolution's demo account. Replace it with your own (see the top of this file). */
export const CYMATIC_DEMO_KEY = "ek_biqgfhte6l7dhaya3qyw";

export interface SliderRevolutionHeroProps {
  /**
   * The embed key of your module in Slider Revolution Anywhere: open the module, click Embed and copy the `ek_...` part.
   * A free account is enough. The demo passes CYMATIC_DEMO_KEY.
   */
  embedKey: string;
  /** Accessible name of the region, read by screen readers. Default: "Animated hero". */
  ariaLabel?: string;
  /** Extra classes for the outer section, for example "overflow-hidden rounded-xl". */
  className?: string;
  /**
   * Classes for the loading placeholder, shown until the module has drawn.
   * Default: "h-svh min-h-[700px]". The module fills the screen and is at least 700 px tall, so the placeholder reserves the same space.
   */
  placeholderClassName?: string;
}

const join = (...c: Array<string | false | undefined>) => c.filter(Boolean).join(" ");

// One line in the browser console, once, only on localhost and only while the demo key is in use.
let hinted = false;
function hintDemoKey(embedKey: string) {
  if (hinted || embedKey !== CYMATIC_DEMO_KEY || typeof window === "undefined") return;
  if (!/^(localhost|127\.0\.0\.1|\[::1\])$/.test(window.location.hostname)) return;
  hinted = true;
  console.info("Cymatic Particle Hero is playing Slider Revolution's demo module. To use your own, see the steps at the top of the component file.");
}

/**
 * An animated full-screen hero for the top of a landing page, made in Slider Revolution Anywhere.
 * Design, words and motion live in your SR Anywhere module: publish it again there and every app
 * that shows this key updates. No slider library in your bundle; the module's script loads async
 * from Slider Revolution's edge.
 */
export function SliderRevolutionHero({
  embedKey,
  ariaLabel = "Animated hero",
  className,
  placeholderClassName = "h-svh min-h-[700px]",
}: SliderRevolutionHeroProps) {
  const host = useRef<HTMLDivElement>(null);
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const el = host.current;
    if (!el || !embedKey) return;
    hintDemoKey(embedKey);
    setReady(false);
    setFailed(false);
    const script = document.createElement("script");
    script.src = `https://embed.sliderrevolution.com/i/${embedKey}/embed.js`;
    script.async = true;
    script.onerror = () => setFailed(true);
    el.appendChild(script);
    // The module draws itself into the host; the placeholder goes as soon as the host has a height.
    const observer = new ResizeObserver(() => {
      if (el.offsetHeight > 0) setReady(true);
    });
    observer.observe(el);
    return () => {
      observer.disconnect();
      // Lets the module load again when the user navigates back to this page.
      el.replaceChildren();
      const loaders = (window as unknown as { __sraLoaders?: Record<string, unknown> }).__sraLoaders;
      if (loaders) delete loaders["SR7_" + embedKey.replace(/[^A-Za-z0-9]/g, "") + "_1"];
    };
  }, [embedKey]);

  return (
    <section aria-label={ariaLabel} aria-busy={!ready && !failed} className={join("relative w-full", className)}>
      {!ready && (
        <div
          aria-hidden="true"
          className={join("w-full rounded-md bg-muted", !failed && "animate-pulse", placeholderClassName)}
        />
      )}
      <div ref={host} className="sr-anywhere-embed-host w-full" />
    </section>
  );
}

export default SliderRevolutionHero;
