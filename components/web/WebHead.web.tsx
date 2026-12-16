import { Colors } from '@/constants/Colors';
import { APP_NAME } from '@/constants/Brand';

export const WEB_TITLE = APP_NAME;

/**
 * Web: tab title and iPhone home-screen icon on every page. Plain elements, which React 19
 * hoists into <head>, both in the static export and after hydration. expo-router/head (helmet)
 * isn't written into the static HTML on SDK 58, and a custom app/+html.tsx dropped the bundle
 * <script> tags and styles. The favicon (/favicon.ico) comes from app.json `web.favicon`.
 */
export function WebHead() {
  return (
    <>
      <title>{WEB_TITLE}</title>
      <meta name="apple-mobile-web-app-title" content={WEB_TITLE} />
      <meta name="theme-color" content={Colors.background} />
      <link rel="apple-touch-icon" sizes="180x180" href="/apple-touch-icon.png" />
    </>
  );
}
