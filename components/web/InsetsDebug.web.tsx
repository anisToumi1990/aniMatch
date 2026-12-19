import { useEffect, useState } from 'react';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { APP_WORDMARK } from '@/constants/Brand';

/**
 * TEMPORARY layout debugger for the tab bar gap in the iPhone Home Screen app (no URL bar there).
 * On: `?debug=insets`, or tap the "ANIMATCH AURA" wordmark 5 times within 3 s (toggles; kept in
 * localStorage). Remove once the gap is fixed.
 */
const STORAGE_KEY = 'animatch.debug.insets';
const TAPS_NEEDED = 5;
const TAP_WINDOW_MS = 3000;

function readStored(): boolean {
  try {
    return window.localStorage.getItem(STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

function writeStored(isOn: boolean) {
  try {
    window.localStorage.setItem(STORAGE_KEY, isOn ? '1' : '0');
  } catch {
    // Storage can be blocked; the overlay then only lasts until reload.
  }
}

function hasQueryFlag(): boolean {
  try {
    return new URLSearchParams(window.location.search).get('debug') === 'insets';
  } catch {
    return false;
  }
}

function n(value: number | undefined | null): string {
  return typeof value === 'number' ? String(Math.round(value * 10) / 10) : 'n/a';
}

function describe(el: Element): string {
  const r = el.getBoundingClientRect();
  const cs = getComputedStyle(el);
  const role = el.getAttribute('role');
  const name = `${el.tagName.toLowerCase()}${role ? `[${role}]` : ''}`;
  const extras = [
    cs.position !== 'static' ? cs.position : '',
    cs.display === 'none' ? 'display:none' : '',
    cs.transform !== 'none' ? `tf:${cs.transform}` : '',
    parseFloat(cs.paddingTop) ? `pt${n(parseFloat(cs.paddingTop))}` : '',
    parseFloat(cs.paddingBottom) ? `pb${n(parseFloat(cs.paddingBottom))}` : '',
    parseFloat(cs.marginTop) ? `mt${n(parseFloat(cs.marginTop))}` : '',
    parseFloat(cs.marginBottom) ? `mb${n(parseFloat(cs.marginBottom))}` : '',
    parseFloat(cs.minHeight) ? `minH${n(parseFloat(cs.minHeight))}` : '',
    cs.boxSizing !== 'border-box' ? cs.boxSizing : '',
  ].filter(Boolean);
  return `${name} y${n(r.top)}-${n(r.bottom)} h${n(r.height)} ${extras.join(' ')}`;
}

function measure(jsBottom: number, jsTop: number): string[] {
  const probe = document.createElement('div');
  probe.style.cssText =
    'position:fixed;left:0;top:0;width:0;height:0;visibility:hidden;' +
    'padding-top:env(safe-area-inset-top,0px);padding-bottom:env(safe-area-inset-bottom,0px)';
  document.body.appendChild(probe);
  const cs = getComputedStyle(probe);
  const envBottom = parseFloat(cs.paddingBottom) || 0;
  const envTop = parseFloat(cs.paddingTop) || 0;
  probe.remove();

  const vv = window.visualViewport;
  const standalone =
    (navigator as unknown as { standalone?: boolean }).standalone === true ||
    window.matchMedia('(display-mode: standalone)').matches;
  const H = window.innerHeight;
  const out: string[] = [
    `standalone ${standalone} | env top/bottom ${n(envTop)}/${n(envBottom)} | JS insets ${n(jsTop)}/${n(jsBottom)}`,
    `innerH ${n(H)} vv.h ${n(vv?.height)} vv.top ${n(vv?.offsetTop)} screen.h ${n(window.screen.height)} docEl.clientH ${n(document.documentElement.clientHeight)}`,
    `html: ${describe(document.documentElement)}`,
    `body: ${describe(document.body)}`,
  ];

  const tablist = document.querySelector('[role="tablist"]');
  if (!tablist) {
    out.push('no tab bar on this screen');
    return out;
  }

  // The bar and every ancestor up to body (outermost first).
  const chain: Element[] = [];
  for (let el: Element | null = tablist; el && el !== document.body; el = el.parentElement) chain.unshift(el);
  out.push(`-- tab bar + ancestors (expect bar h ${n(49 + envBottom)}) --`);
  chain.forEach((el, i) => out.push(`${' '.repeat(Math.min(i, 8))}${describe(el)}`));

  const bar = tablist.parentElement;
  if (bar) {
    out.push(`tab bar bottom -> screen bottom: ${n(H - bar.getBoundingClientRect().bottom)}`);
  }
  let labelBottom = 0;
  tablist.querySelectorAll('div').forEach((el) => {
    if (el.children.length === 0 && el.textContent) {
      labelBottom = Math.max(labelBottom, el.getBoundingClientRect().bottom);
    }
  });
  out.push(`last label bottom -> screen bottom: ${labelBottom ? n(H - labelBottom) : 'n/a'} (expect ${n(envBottom)})`);

  // Everything painted between the tab list and the screen bottom: probe a column every 8px.
  const seen = new Set<Element>();
  const start = Math.floor(tablist.getBoundingClientRect().bottom);
  const lines: string[] = [];
  for (let y = start; y < H; y += 8) {
    for (const x of [6, Math.round(window.innerWidth / 2)]) {
      for (const el of document.elementsFromPoint(x, Math.min(y, H - 1))) {
        if (seen.has(el) || chain.includes(el) || el === document.documentElement || el === document.body) continue;
        seen.add(el);
        lines.push(describe(el));
      }
    }
  }
  out.push(`-- elements below the tab list (${lines.length}) --`);
  out.push(...lines.slice(0, 14));
  out.push(`viewport meta: ${Array.from(document.querySelectorAll('meta[name="viewport"]')).map((m) => m.getAttribute('content')).join(' | ')}`);
  return out;
}

export function InsetsDebug() {
  const insets = useSafeAreaInsets();
  const [isOn, setIsOn] = useState(false);
  const [lines, setLines] = useState<string[]>([]);

  useEffect(() => {
    setIsOn(hasQueryFlag() || readStored());
  }, []);

  // 5 quick taps on the wordmark toggle the overlay (pointerup also fires for taps on iOS).
  useEffect(() => {
    let taps: number[] = [];
    const onPointerUp = (ev: PointerEvent) => {
      const target = ev.target instanceof Element ? ev.target : null;
      if (!target || (target.textContent ?? '').trim() !== APP_WORDMARK) return;
      const now = Date.now();
      taps = [...taps.filter((t) => now - t < TAP_WINDOW_MS), now];
      if (taps.length < TAPS_NEEDED) return;
      taps = [];
      setIsOn((previous) => {
        writeStored(!previous);
        return !previous;
      });
    };
    document.addEventListener('pointerup', onPointerUp, true);
    return () => document.removeEventListener('pointerup', onPointerUp, true);
  }, []);

  useEffect(() => {
    if (!isOn) return;
    const update = () => setLines(measure(insets.bottom, insets.top));
    update();
    const id = setInterval(update, 800);
    return () => clearInterval(id);
  }, [isOn, insets.bottom, insets.top]);

  if (!isOn) return null;

  // Below the header (so the wordmark stays tappable: the overlay ignores pointer events anyway).
  return (
    <pre
      style={{
        position: 'fixed',
        top: 'calc(env(safe-area-inset-top, 0px) + 48px)',
        left: 0,
        right: 0,
        margin: 0,
        padding: 4,
        zIndex: 2147483647,
        pointerEvents: 'none',
        background: 'rgba(0,0,0,0.88)',
        color: '#7CFC00',
        font: '8.5px/10.5px ui-monospace, Menlo, monospace',
        whiteSpace: 'pre-wrap',
        wordBreak: 'break-all',
      }}>
      {lines.join('\n')}
    </pre>
  );
}
