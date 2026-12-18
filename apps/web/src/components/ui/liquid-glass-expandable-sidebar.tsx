"use client";

/**
 * Liquid Glass Expandable Sidebar.
 *
 * Based on "Liquid Glass Expandable Sidebar" by Troy Lorents / Automate Flows (MIT, notice below).
 * The copy we received was cut off partway through, so this file keeps the original's styles, types
 * and helpers, and re-implements the sidebar component itself for MAPTLE. The original's SVG
 * backdrop refraction is not included: CSS glass (blur, tint, edge light) renders on its own, which
 * the original also falls back to where SVG backdrop filters are unavailable.
 *
 * A glass sidebar that expands from an icon rail into searchable, grouped navigation. The link list
 * scrolls between the header and footer so both remain reachable in short frames. Supports nested
 * links, light and dark themes, and reduced motion. Set activeId from your current route or the
 * section in view. Links work without a client router. Omit theme to use your host's semantic colors.
 *
 * MIT License. Copyright (c) Troy Lorents / Automate Flows.
 * Permission is hereby granted, free of charge, to any person obtaining a copy of this software and
 * associated documentation files (the "Software"), to deal in the Software without restriction,
 * including without limitation the rights to use, copy, modify, merge, publish, distribute,
 * sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is
 * furnished to do so, subject to the following conditions: The above copyright notice and this
 * permission notice shall be included in all copies or substantial portions of the Software.
 * THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT
 * NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND
 * NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM,
 * DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT
 * OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.
 */

import {
  useEffect, useId, useLayoutEffect, useMemo, useRef, useState,
  type CSSProperties, type MouseEvent, type ReactNode,
} from "react";
import { ArrowLeftToLine, ArrowRightFromLine, ChevronDown, Search, X } from "lucide-react";
import { gsap } from "gsap";
import { Flip } from "gsap/Flip";
import { useGSAP } from "@gsap/react";

gsap.registerPlugin(Flip, useGSAP);

// ---------------------------------------------------------------- original styles (unchanged)

const navigationStyles = `
.gn-scope {
  --gn-card: var(--color-card, Canvas);
  --gn-ink: var(--color-card-foreground, var(--color-foreground, CanvasText));
  --gn-muted: color-mix(in srgb, var(--gn-ink) 78%, var(--gn-card));
  --gn-accent: var(--color-primary, Highlight);
  --gn-ring: color-mix(in srgb, var(--color-ring, Highlight) 30%, var(--gn-ink));
  --gn-line: var(--color-border, color-mix(in srgb, var(--gn-ink) 25%, var(--gn-card)));
  --gn-tint: var(--gn-card);
  --gn-edge-light: var(--color-glass-highlight, light-dark(Canvas, CanvasText));
  --gn-shadow: var(--color-glass-shadow, light-dark(CanvasText, Canvas));
  --gn-selection: color-mix(in srgb, var(--gn-accent) 15%, var(--gn-card));
  color: var(--gn-ink);
  font: inherit;
  min-inline-size: 0;
  max-inline-size: 100%;
}

.gn-scope[data-gn-theme="light"] { color-scheme: light; }
.gn-scope[data-gn-theme="dark"] { color-scheme: dark; }
.gn-scope[data-gn-theme] { --gn-card: Canvas; --gn-ink: CanvasText; --gn-ring: Highlight; }
.gn-scope *, .gn-scope *::before, .gn-scope *::after { box-sizing: border-box; }
.gn-scope [hidden] { display: none !important; }
.gn-scope a { color: inherit; text-decoration: none; }
.gn-scope button, .gn-scope input { font: inherit; color: inherit; }
.gn-scope button { cursor: pointer; }
.gn-scope :focus-visible {
  outline: 2px solid var(--gn-ring);
  outline-offset: 2px;
  box-shadow: 0 0 0 2px var(--gn-card);
}
.gn-scope ::selection { background: var(--gn-accent); color: var(--color-primary-foreground, HighlightText); }

.gn-material {
  --gn-scrim: 54%;
  --gn-face-light: 7%;
  background:
    linear-gradient(150deg, color-mix(in srgb, var(--gn-edge-light) var(--gn-face-light), transparent), transparent 44%),
    linear-gradient(color-mix(in srgb, var(--gn-card) var(--gn-scrim), transparent), color-mix(in srgb, var(--gn-card) var(--gn-scrim), transparent)),
    color-mix(in srgb, var(--gn-tint) calc(var(--gn-opacity) * 100%), transparent);
  -webkit-backdrop-filter: blur(var(--gn-blur)) saturate(var(--gn-saturation));
  backdrop-filter: blur(var(--gn-blur)) saturate(var(--gn-saturation)) var(--gn-displacement, blur(0px));
  mask-image: var(--gn-lens-mask, none);
  box-shadow:
    inset 0 0 0 .75px color-mix(in srgb, var(--gn-edge-light) calc(var(--gn-edge) * 48%), transparent),
    inset 0 1px 1px color-mix(in srgb, var(--gn-edge-light) calc(var(--gn-edge) * 92%), transparent),
    inset 0 -1px 1px color-mix(in srgb, var(--gn-edge-light) calc(var(--gn-edge) * 60%), transparent),
    inset 0 7px 10px -7px color-mix(in srgb, var(--gn-edge-light) calc(var(--gn-bend) * 60%), transparent),
    inset 0 -7px 10px -7px color-mix(in srgb, CanvasText calc(var(--gn-bend) * 24%), transparent),
    0 12px 24px -15px color-mix(in srgb, var(--gn-shadow) 50%, transparent);
}

.gn-filter-defs { position: absolute; pointer-events: none; }
.gn-sr-only {
  position: absolute;
  width: 1px;
  height: 1px;
  margin: -1px;
  padding: 0;
  overflow: hidden;
  clip-path: inset(50%);
  white-space: nowrap;
}

@supports not ((backdrop-filter: blur(1px)) or (-webkit-backdrop-filter: blur(1px))) {
  .gn-material { background: var(--gn-card); }
}
@media (prefers-reduced-transparency: reduce), (prefers-contrast: more), (forced-colors: active) {
  .gn-material {
    background: var(--gn-card);
    backdrop-filter: none;
    -webkit-backdrop-filter: none;
  }
}
@media (forced-colors: active) {
  .gn-material { border: 1px solid CanvasText; box-shadow: none; }
  .gn-scope :focus-visible { outline-color: Highlight; }
}

.gn-sidebar {
  --gn-muted: color-mix(in srgb, var(--gn-ink) 96%, var(--gn-card));
  --gn-sidebar-limit: max(212px, calc(100svh - var(--gn-sidebar-inset, 56px)));
  position: relative;
  inline-size: 260px;
  max-inline-size: 100%;
  min-block-size: min(480px, var(--gn-sidebar-limit));
  max-block-size: var(--gn-sidebar-limit);
  padding: 12px;
  border-radius: 26px;
  display: flex;
  flex-direction: column;
}
.gn-sidebar-surface {
  --gn-scrim: 66%;
  --gn-face-light: 4%;
  position: absolute;
  inset: 0;
  border-radius: inherit;
  pointer-events: none;
}
.gn-sidebar > :not(.gn-sidebar-surface) { position: relative; }
.gn-sidebar[data-expanded="false"] { inline-size: 68px; padding-inline: 8px; border-radius: 32px; }
.gn-sidebar :is(button, input, a) { min-block-size: 44px; }
.gn-sidebar :is(button, a) { min-inline-size: 44px; touch-action: manipulation; }
.gn-sidebar button {
  display: grid;
  place-items: center;
  background: transparent;
  border: 0;
  border-radius: 12px;
  inline-size: 44px;
  padding: 0;
  flex: 0 0 44px;
}
.gn-sidebar :is(button, a):hover { background: color-mix(in srgb, var(--gn-card) 20%, transparent); }
.gn-sidebar :is(a, button, input):focus-visible { position: relative; z-index: 1; outline-offset: -2px; box-shadow: none; }
.gn-sidebar svg { inline-size: 17px; block-size: 17px; stroke-width: 1.8; flex: none; }

.gn-sidebar-brand {
  display: flex;
  align-items: center;
  gap: 9px;
  padding-block-end: 12px;
}
.gn-sidebar-brand button { margin-inline-start: auto; }
.gn-sidebar[data-expanded="false"] .gn-sidebar-brand { flex-direction: column; gap: 3px; }
.gn-sidebar[data-expanded="false"] .gn-sidebar-brand button { margin: 0; }
.gn-sidebar-mark, .gn-sidebar-avatar {
  display: grid;
  place-items: center;
  flex: none;
  inline-size: 34px;
  block-size: 34px;
  border-radius: 11px;
  background: var(--gn-selection);
  color: var(--gn-ink);
  box-shadow: inset 0 1px 1px color-mix(in srgb, var(--gn-edge-light) 60%, transparent);
}
.gn-sidebar-mark img { inline-size: 26px; block-size: 26px; object-fit: contain; }
.gn-sidebar-brand-copy, .gn-sidebar-label { min-inline-size: 0; }
.gn-sidebar-brand-copy strong, .gn-sidebar-label strong {
  display: block;
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
  font-size: .875rem;
  font-weight: 700;
}
.gn-sidebar-brand-copy small, .gn-sidebar-account small {
  display: block;
  margin-block-start: 2px;
  color: var(--gn-muted);
  font-size: .6875rem;
  white-space: nowrap;
  text-overflow: ellipsis;
  overflow: hidden;
}
.gn-sidebar-search {
  min-inline-size: 0;
  display: flex;
  align-items: center;
  gap: 7px;
  margin-block-end: 13px;
  padding-inline-start: 10px;
  border: 1px solid var(--gn-line);
  border-radius: 13px;
  background: color-mix(in srgb, var(--gn-card) 24%, transparent);
}
.gn-sidebar-search input {
  inline-size: 100%;
  min-inline-size: 0;
  padding: 0 5px;
  background: transparent;
  border: 0;
  border-radius: 10px;
  font-size: 1rem;
}
.gn-sidebar-search input::placeholder { color: var(--gn-muted); opacity: 1; }
.gn-sidebar-search input::-webkit-search-cancel-button { display: none; }
.gn-sidebar-search button { margin-inline-start: -7px; }

.gn-sidebar-body {
  --gn-list-start-fade: 0px;
  --gn-list-end-fade: 0px;
  position: relative;
  flex: 1 1 auto;
  min-block-size: 0;
  overflow-y: auto;
  overflow-x: hidden;
  scrollbar-width: thin;
  scrollbar-color: color-mix(in srgb, var(--gn-ink) 28%, transparent) transparent;
}
.gn-sidebar-body[data-scrollable="true"] {
  mask-image: linear-gradient(transparent, black var(--gn-list-start-fade),
    black calc(100% - var(--gn-list-end-fade)), transparent);
}
.gn-sidebar-body[data-scroll-start="true"] { --gn-list-start-fade: 12px; }
.gn-sidebar-body[data-scroll-end="true"] { --gn-list-end-fade: 16px; }
.gn-sidebar-body:focus-within { mask-image: none; }
.gn-sidebar[data-expanded="false"] .gn-sidebar-body[data-scrollable="false"] { overflow: visible; }
.gn-sidebar-brand, .gn-sidebar-search, .gn-sidebar-account { flex-shrink: 0; }
.gn-sidebar-selection {
  position: absolute;
  inset: 0 0 auto;
  height: 44px;
  opacity: 0;
  border-radius: 17px;
  pointer-events: none;
  background: color-mix(in srgb, var(--gn-selection) calc(var(--gn-strength) * 68%), transparent);
  box-shadow:
    inset 0 1px 1px color-mix(in srgb, var(--gn-edge-light) calc(var(--gn-strength) * 60%), transparent),
    inset 0 -1px 1px color-mix(in srgb, var(--gn-line) calc(var(--gn-strength) * 60%), transparent);
}
.gn-sidebar-group + .gn-sidebar-group {
  margin-block-start: 9px;
  padding-block-start: 9px;
  border-block-start: 1px solid var(--gn-line);
}
.gn-sidebar-group p { margin: 0 9px 3px; color: var(--gn-muted); font-size: .6875rem; font-weight: 650; }
.gn-sidebar-group ul { list-style: none; margin: 0; padding: 0; }
.gn-sidebar-row { display: flex; align-items: center; }
.gn-sidebar-row a, .gn-sidebar-children a, .gn-sidebar-account {
  display: flex;
  align-items: center;
  position: relative;
  gap: 9px;
  padding-inline: 10px;
  border-radius: 15px;
  min-inline-size: 0;
}
.gn-sidebar-row a { flex: 1; }
.gn-sidebar-icon { display: grid; place-items: center; flex: 0 0 18px; }
.gn-sidebar-label {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: .8125rem;
}
.gn-sidebar a[data-selected="true"] { font-weight: 750; }
.gn-sidebar a[data-selected="true"]::after {
  content: "";
  margin-inline-start: auto;
  flex: 0 0 4px;
  block-size: 4px;
  border-radius: 50%;
  background: var(--gn-ink);
}
.gn-sidebar-disclosure[aria-expanded="false"] svg { transform: rotate(-90deg); }
.gn-sidebar-group .gn-sidebar-children {
  margin-inline-start: 18px;
  border-inline-start: 1px solid var(--gn-line);
  padding-inline-start: 5px;
}
.gn-sidebar-children a { padding-inline-start: 8px; }
.gn-sidebar-children svg { inline-size: 14px; block-size: 14px; }
.gn-sidebar-badge { inline-size: 6px; block-size: 6px; flex: none; border-radius: 50%; background: var(--gn-accent); }
.gn-sidebar-empty { margin: 0; padding: 10px 4px; color: var(--gn-muted); font-size: .8125rem; }
.gn-sidebar-account {
  min-block-size: 54px;
  margin-block-start: 12px;
  padding: 8px 2px 0;
  border-block-start: 1px solid var(--gn-line);
  border-radius: 0 0 14px 14px;
}
.gn-sidebar-account[aria-current] { background: var(--gn-selection); }
.gn-sidebar-avatar { border-radius: 50%; font-size: .6875rem; font-weight: 750; }
.gn-sidebar-account > svg { margin-inline-start: auto; }
.gn-sidebar[data-expanded="false"] :is(.gn-sidebar-row a, .gn-sidebar-account) { justify-content: center; padding-inline: 0; }
.gn-sidebar[data-expanded="false"] .gn-sidebar-row a[data-selected="true"]::after { position: absolute; inset-inline-end: 5px; }
/* Collapsed: the label stays in the accessibility tree (visually hidden), and shows as a tooltip on hover or focus. */
.gn-sidebar[data-expanded="false"] .gn-sidebar-label {
  position: absolute;
  inset-inline-start: calc(100% + 8px);
  z-index: 2;
  inline-size: 1px;
  max-inline-size: 1px;
  block-size: 1px;
  padding: 0;
  overflow: hidden;
  clip-path: inset(50%);
  background: var(--gn-card);
  border-radius: 7px;
  box-shadow: 0 4px 12px color-mix(in srgb, var(--gn-shadow) 18%, transparent);
}
.gn-sidebar[data-expanded="false"] a:is(:hover, :focus-visible) .gn-sidebar-label {
  inline-size: max-content;
  max-inline-size: 144px;
  block-size: auto;
  padding: 6px 9px;
  overflow: visible;
  clip-path: none;
}

@media (forced-colors: active) {
  .gn-sidebar a { color: LinkText; }
  .gn-sidebar a[data-selected="true"], .gn-sidebar-account[aria-current] { border: 1px solid Highlight; }
  .gn-sidebar-search { border-color: CanvasText; }
}
`;

// ---------------------------------------------------------------- original types and helpers

const clearNavigationGlass = {
  blur: 2,
  opacity: 0.08,
  saturation: 1.3,
  edge: 0.85,
  distortion: 28,
};

type GlassSettings = {
  blur: number;
  opacity: number;
  saturation: number;
  tint: string;
  edge: number;
  /** Used by the original's SVG refraction, which this version does not include. */
  distortion: number;
};

type NavigationGlassProps = {
  /** Optional material overrides. Defaults are clear glass. */
  glass?: Partial<GlassSettings>;
  /** Omitting this inherits the host's scheme and semantic CSS variables. */
  theme?: "light" | "dark";
  /** A CSS color override for the selection accent. */
  accent?: string;
  /** Motion defaults to on, subject to the visitor's reduced-motion setting. */
  motion?: boolean;
  effects?: { speed?: number };
  className?: string;
  style?: CSSProperties;
};

function isPlainNavigation(event: MouseEvent<HTMLAnchorElement>) {
  return !event.defaultPrevented && event.button === 0 &&
    !event.ctrlKey && !event.metaKey && !event.shiftKey && !event.altKey &&
    event.currentTarget.target !== "_blank";
}

const range = (value: number | undefined, fallback: number, min: number, max: number) =>
  typeof value === "number" && Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : fallback;

const navigationSpeed = (speed?: number) => range(speed, 1, 0.5, 2);

function useNavigationReducedMotion(motion: boolean) {
  const [reduced, setReduced] = useState(() =>
    typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
  useEffect(() => {
    const media = window.matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => setReduced(media.matches);
    media.addEventListener("change", update);
    update();
    return () => media.removeEventListener("change", update);
  }, []);
  return reduced || !motion;
}

// ---------------------------------------------------------------- sidebar (re-implemented)

export type SidebarLink = {
  id: string;
  label: string;
  href: string;
  icon?: ReactNode;
  /** Spoken as well as shown. For example, "2 unread messages". */
  badge?: string;
  /** Nested links, shown under a disclosure while expanded. */
  children?: SidebarLink[];
};

export type SidebarGroup = { id: string; label: string; items: SidebarLink[] };

export type SidebarFooter = {
  label: string;
  caption?: string;
  href: string;
  /** Initials or an icon, shown in the round avatar. */
  avatar: ReactNode;
  /** Marks the footer link as the current page. */
  current?: boolean;
};

export type GlassSidebarProps = NavigationGlassProps & {
  brand: { name: string; caption?: string; mark: ReactNode };
  groups: SidebarGroup[];
  /** The current route or section ID. Omit it when no link matches. */
  activeId?: string;
  footer?: SidebarFooter;
  /** Uncontrolled starting state. Default: expanded. */
  defaultExpanded?: boolean;
  /** Controlled state; pair with onExpandedChange. */
  expanded?: boolean;
  onExpandedChange?: (expanded: boolean) => void;
  /** Accessible name of the navigation landmark. Default: "Main". */
  label?: string;
  searchPlaceholder?: string;
  /** For client routers. Call event.preventDefault() to handle the link yourself. */
  onNavigate?: (item: SidebarLink, event: MouseEvent<HTMLAnchorElement>) => void;
};

const matches = (item: SidebarLink, q: string): boolean =>
  item.label.toLowerCase().includes(q) || !!item.children?.some(c => matches(c, q));

function filterItems(items: SidebarLink[], q: string): SidebarLink[] {
  if (!q) return items;
  return items.filter(i => matches(i, q)).map(i =>
    i.children && !i.label.toLowerCase().includes(q) ? { ...i, children: filterItems(i.children, q) } : i);
}

const containsId = (item: SidebarLink, id?: string): boolean =>
  !!id && (item.id === id || !!item.children?.some(c => containsId(c, id)));

export function GlassSidebar({
  brand, groups, activeId, footer, defaultExpanded = true, expanded: controlled, onExpandedChange,
  label = "Main", searchPlaceholder = "Search", onNavigate,
  glass, theme, accent, motion = true, effects, className, style,
}: GlassSidebarProps) {
  const [uncontrolled, setUncontrolled] = useState(defaultExpanded);
  const expanded = controlled ?? uncontrolled;
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const reduced = useNavigationReducedMotion(motion);
  const duration = 0.32 / navigationSpeed(effects?.speed);

  const root = useRef<HTMLElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const selection = useRef<HTMLSpanElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const flipState = useRef<Flip.FlipState | null>(null);
  const bodyId = useId();

  const q = query.trim().toLowerCase();
  const visible = useMemo(
    () => groups.map(g => ({ ...g, items: filterItems(g.items, q) })).filter(g => g.items.length),
    [groups, q],
  );

  function setExpanded(next: boolean, focusSearch = false) {
    if (root.current && !reduced) flipState.current = Flip.getState(root.current);
    if (controlled === undefined) setUncontrolled(next);
    onExpandedChange?.(next);
    if (focusSearch) requestAnimationFrame(() => search.current?.focus());
  }

  // Width change between rail and panel, animated from the captured state.
  useLayoutEffect(() => {
    const state = flipState.current;
    flipState.current = null;
    if (state && root.current) Flip.from(state, { duration, ease: "power2.inOut", scale: false, simple: true });
  }, [expanded, duration]);

  // The selection highlight follows the active link.
  useGSAP(() => {
    const pill = selection.current, list = body.current;
    if (!pill || !list) return;
    const link = activeId ? list.querySelector<HTMLElement>(`[data-nav-id="${CSS.escape(activeId)}"]`) : null;
    if (!link) { gsap.to(pill, { opacity: 0, duration: reduced ? 0 : duration }); return; }
    const box = link.getBoundingClientRect(), frame = list.getBoundingClientRect();
    gsap.to(pill, {
      y: box.top - frame.top + list.scrollTop, x: box.left - frame.left, width: box.width, height: box.height,
      opacity: 1, duration: reduced ? 0 : duration, ease: "power3.out",
    });
  }, { dependencies: [activeId, expanded, q, open, reduced, duration], scope: root });

  // Fade the list's edges only where more links are scrolled out of view.
  useEffect(() => {
    const list = body.current;
    if (!list) return;
    const update = () => {
      const scrollable = list.scrollHeight > list.clientHeight + 1;
      list.dataset.scrollable = String(scrollable);
      list.dataset.scrollStart = String(scrollable && list.scrollTop > 1);
      list.dataset.scrollEnd = String(scrollable && list.scrollTop + list.clientHeight < list.scrollHeight - 1);
    };
    update();
    list.addEventListener("scroll", update, { passive: true });
    const observer = new ResizeObserver(update);
    observer.observe(list);
    return () => { list.removeEventListener("scroll", update); observer.disconnect(); };
  }, [expanded, visible]);

  const material = {
    "--gn-blur": `${range(glass?.blur, clearNavigationGlass.blur, 0, 40)}px`,
    "--gn-opacity": range(glass?.opacity, clearNavigationGlass.opacity, 0, 1),
    "--gn-saturation": range(glass?.saturation, clearNavigationGlass.saturation, 0, 3),
    "--gn-edge": range(glass?.edge, clearNavigationGlass.edge, 0, 1.5),
    "--gn-bend": range(glass?.edge, clearNavigationGlass.edge, 0, 1.5),
    "--gn-strength": 1,
    ...(glass?.tint ? { "--gn-tint": glass.tint } : {}),
    ...(accent ? { "--gn-accent": accent } : {}),
  } as CSSProperties;

  function link(item: SidebarLink, nested = false) {
    const selected = item.id === activeId;
    const hasChildren = !!item.children?.length;
    const isOpen = q ? true : open[item.id] ?? containsId(item, activeId);
    const anchor = (
      <a
        href={item.href}
        data-nav-id={item.id}
        data-selected={selected}
        aria-current={selected ? "location" : undefined}
        onClick={e => { if (isPlainNavigation(e)) onNavigate?.(item, e); }}
      >
        {item.icon && <span className="gn-sidebar-icon" aria-hidden>{item.icon}</span>}
        <span className="gn-sidebar-label">{item.label}</span>
        {item.badge && <><span className="gn-sidebar-badge" aria-hidden /><span className="gn-sr-only">{item.badge}</span></>}
      </a>
    );
    return (
      <li key={item.id}>
        {nested ? anchor : (
          <div className="gn-sidebar-row">
            {anchor}
            {hasChildren && expanded && (
              <button
                type="button"
                className="gn-sidebar-disclosure"
                aria-expanded={isOpen}
                aria-label={`${isOpen ? "Hide" : "Show"} links under ${item.label}`}
                onClick={() => setOpen(o => ({ ...o, [item.id]: !isOpen }))}
              >
                <ChevronDown aria-hidden />
              </button>
            )}
          </div>
        )}
        {hasChildren && expanded && isOpen && (
          <ul className="gn-sidebar-children">{item.children!.map(c => link(c, true))}</ul>
        )}
      </li>
    );
  }

  return (
    <nav
      ref={root}
      aria-label={label}
      className={["gn-scope gn-sidebar", className].filter(Boolean).join(" ")}
      data-expanded={expanded}
      data-gn-theme={theme}
      style={{ ...material, ...style }}
    >
      <style>{navigationStyles}</style>
      <span className="gn-material gn-sidebar-surface" aria-hidden />

      <div className="gn-sidebar-brand">
        <span className="gn-sidebar-mark" aria-hidden>{brand.mark}</span>
        {expanded && (
          <span className="gn-sidebar-brand-copy">
            <strong>{brand.name}</strong>
            {brand.caption && <small>{brand.caption}</small>}
          </span>
        )}
        <button
          type="button"
          aria-expanded={expanded}
          aria-controls={bodyId}
          aria-label={expanded ? "Collapse navigation" : "Expand navigation"}
          onClick={() => setExpanded(!expanded)}
        >
          {expanded ? <ArrowLeftToLine aria-hidden /> : <ArrowRightFromLine aria-hidden />}
        </button>
      </div>

      {expanded ? (
        <div className="gn-sidebar-search" role="search">
          <Search aria-hidden />
          <input
            ref={search}
            type="search"
            value={query}
            placeholder={searchPlaceholder}
            aria-label={searchPlaceholder}
            onChange={e => setQuery(e.target.value)}
            onKeyDown={e => { if (e.key === "Escape" && query) { e.preventDefault(); setQuery(""); } }}
          />
          {query && (
            <button type="button" aria-label="Clear search" onClick={() => { setQuery(""); search.current?.focus(); }}>
              <X aria-hidden />
            </button>
          )}
        </div>
      ) : (
        <button type="button" aria-label="Search navigation" onClick={() => setExpanded(true, true)} style={{ marginBlockEnd: 13 }}>
          <Search aria-hidden />
        </button>
      )}

      <div ref={body} id={bodyId} className="gn-sidebar-body">
        <span ref={selection} className="gn-sidebar-selection" aria-hidden />
        {visible.length === 0 && <p className="gn-sidebar-empty">No links match “{query.trim()}”.</p>}
        {visible.map(group => (
          <div key={group.id} className="gn-sidebar-group">
            {expanded && <p id={`${bodyId}-${group.id}`}>{group.label}</p>}
            <ul aria-labelledby={expanded ? `${bodyId}-${group.id}` : undefined} aria-label={expanded ? undefined : group.label}>
              {group.items.map(item => link(item))}
            </ul>
          </div>
        ))}
      </div>

      {footer && (
        <a className="gn-sidebar-account" href={footer.href} aria-current={footer.current ? "page" : undefined} aria-label={expanded ? undefined : footer.label}>
          <span className="gn-sidebar-avatar" aria-hidden>{footer.avatar}</span>
          {expanded && (
            <span className="gn-sidebar-brand-copy">
              <strong>{footer.label}</strong>
              {footer.caption && <small>{footer.caption}</small>}
            </span>
          )}
        </a>
      )}
    </nav>
  );
}

export default GlassSidebar;
