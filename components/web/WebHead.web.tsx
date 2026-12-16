import { Colors } from '@/constants/Colors';
import { APP_NAME } from '@/constants/Brand';

export const WEB_TITLE = APP_NAME;

/**
 * Expo's default viewport plus viewport-fit=cover. In the Home Screen app (standalone,
 * black-translucent status bar) the page draws under the notch and the home indicator;
 * without viewport-fit=cover, env(safe-area-inset-*) stays 0 and react-native-safe-area-context
 * reports no insets. Rendered after Expo's own viewport tag, and the last one wins.
 */
export const WEB_VIEWPORT = 'width=device-width, initial-scale=1, shrink-to-fit=no, viewport-fit=cover';

/**
 * Full-screen dark canvas. Expo's reset sizes html / body / #root with height: 100%, which in
 * the iPhone Home Screen app (black-translucent status bar) can end above the bottom of the
 * screen: the uncovered area showed white under the tab bar. So:
 * - html and body are the app background, so nothing can ever show white (the html background
 *   paints the whole canvas, safe areas included);
 * - #root is pinned to the screen edges (fixed, inset 0): it fills the full screen, notch and
 *   home indicator included, whatever 100% / 100vh / 100dvh resolve to. Screens pad themselves
 *   with the safe-area insets.
 * `html body #root` outranks Expo's `#root` rule whatever order they load in.
 */
export const WEB_BASE_CSS = [
  `html, body { background-color: ${Colors.background}; overscroll-behavior: none; }`,
  'html body #root { position: fixed; top: 0; right: 0; bottom: 0; left: 0; height: auto; }',
].join('\n');

/**
 * Web: tab title, Home Screen app (PWA) and icons on every page. Plain elements, which React 19
 * hoists into <head>, both in the static export and after hydration. expo-router/head (helmet)
 * isn't written into the static HTML on SDK 58, and a custom app/+html.tsx dropped the bundle
 * <script> tags and styles. The favicon (/favicon.ico) comes from app.json `web.favicon`;
 * public/manifest.json and the icons are copied to dist/ as-is.
 */
export function WebHead() {
  return (
    <>
      <title>{WEB_TITLE}</title>
      <meta name="viewport" content={WEB_VIEWPORT} />
      <meta name="theme-color" content={Colors.background} />
      <link rel="manifest" href="/manifest.json" />
      {/* Opens full screen from the Home Screen (iOS still reads these; Android uses the manifest). */}
      <meta name="apple-mobile-web-app-capable" content="yes" />
      <meta name="mobile-web-app-capable" content="yes" />
      <meta name="apple-mobile-web-app-status-bar-style" content="black-translucent" />
      <meta name="apple-mobile-web-app-title" content={WEB_TITLE} />
      <link rel="apple-touch-icon" sizes="180x180" href="/apple-touch-icon.png" />
      {/* href + precedence: React 19 hoists it into <head> and keeps a single copy. */}
      <style href="animatch-web-base" precedence="default">
        {WEB_BASE_CSS}
      </style>
    </>
  );
}
