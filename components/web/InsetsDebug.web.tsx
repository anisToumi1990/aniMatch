import { useEffect, useState } from 'react';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

/**
 * TEMPORARY: open the site with ?debug=insets (e.g. /?debug=insets, then add it to the Home
 * Screen or relaunch) to print the real numbers on screen. Remove once the tab bar gap is
 * confirmed on a device.
 */
function isEnabled(): boolean {
  try {
    return new URLSearchParams(window.location.search).get('debug') === 'insets';
  } catch {
    return false;
  }
}

function round(n: number | undefined | null): string {
  return typeof n === 'number' ? String(Math.round(n * 10) / 10) : 'n/a';
}

function measure(jsBottom: number, jsTop: number): string[] {
  const probe = document.createElement('div');
  probe.style.cssText =
    'position:fixed;left:0;top:0;width:0;height:0;visibility:hidden;' +
    'padding-top:env(safe-area-inset-top,0px);padding-bottom:env(safe-area-inset-bottom,0px)';
  document.body.appendChild(probe);
  const cs = getComputedStyle(probe);
  const envTop = parseFloat(cs.paddingTop) || 0;
  const envBottom = parseFloat(cs.paddingBottom) || 0;
  probe.remove();

  const vv = window.visualViewport;
  const root = document.getElementById('root')?.getBoundingClientRect();
  const tablist = document.querySelector('[role="tablist"]');
  const bar = tablist?.parentElement?.getBoundingClientRect();
  const content = tablist?.getBoundingClientRect();
  const labels = tablist ? Array.from(tablist.querySelectorAll('div,span')) : [];
  const labelBottom = labels.reduce((max, el) => {
    const r = el.getBoundingClientRect();
    return el.children.length === 0 && el.textContent ? Math.max(max, r.bottom) : max;
  }, 0);
  const standalone =
    (navigator as unknown as { standalone?: boolean }).standalone === true ||
    window.matchMedia('(display-mode: standalone)').matches;
  const viewportMeta = Array.from(document.querySelectorAll('meta[name="viewport"]'))
    .map((m) => m.getAttribute('content'))
    .join(' | ');

  return [
    `standalone: ${standalone}`,
    `env(top / bottom): ${round(envTop)} / ${round(envBottom)}`,
    `JS insets top / bottom: ${round(jsTop)} / ${round(jsBottom)}`,
    `innerHeight: ${round(window.innerHeight)}  vv.height: ${round(vv?.height)}  screen: ${round(window.screen.height)}`,
    `#root: top ${round(root?.top)} bottom ${round(root?.bottom)} h ${round(root?.height)}`,
    `tab bar: top ${round(bar?.top)} h ${round(bar?.height)} (expect ${round(49 + envBottom)})`,
    `tab bar to screen bottom: ${bar ? round(window.innerHeight - bar.top) : 'n/a'}`,
    `tab content (tablist) h: ${round(content?.height)}`,
    `last label bottom to screen bottom: ${labelBottom ? round(window.innerHeight - labelBottom) : 'n/a'} (expect ${round(envBottom)})`,
    `viewport meta: ${viewportMeta}`,
  ];
}

export function InsetsDebug() {
  const insets = useSafeAreaInsets();
  const [isOn, setIsOn] = useState(false);
  const [lines, setLines] = useState<string[]>([]);

  useEffect(() => {
    setIsOn(isEnabled());
  }, []);

  useEffect(() => {
    if (!isOn) return;
    const update = () => setLines(measure(insets.bottom, insets.top));
    update();
    const id = setInterval(update, 700);
    return () => clearInterval(id);
  }, [isOn, insets.bottom, insets.top]);

  if (!isOn) return null;

  return (
    <pre
      style={{
        position: 'fixed',
        top: 'env(safe-area-inset-top, 0px)',
        left: 0,
        right: 0,
        margin: 0,
        padding: 6,
        zIndex: 2147483647,
        pointerEvents: 'none',
        background: 'rgba(0,0,0,0.85)',
        color: '#7CFC00',
        font: '10px/13px ui-monospace, Menlo, monospace',
        whiteSpace: 'pre-wrap',
        wordBreak: 'break-all',
      }}>
      {lines.join('\n')}
    </pre>
  );
}
