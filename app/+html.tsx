import type { PropsWithChildren } from 'react';
import { ScrollViewStyleReset } from 'expo-router/html';

/**
 * Web only: the HTML shell of every statically rendered page (`expo export`).
 * Same as expo-router's default, plus the tab title, the apple-touch-icon
 * (public/apple-touch-icon.png) and the app's dark background.
 * /favicon.ico is generated from app.json `web.favicon` by `expo export`; with a
 * custom shell Expo no longer adds its <link>, so it's linked here.
 */
export default function Root({ children }: PropsWithChildren) {
  return (
    <html lang="en">
      <head>
        <meta charSet="utf-8" />
        <meta httpEquiv="X-UA-Compatible" content="IE=edge" />
        <meta name="viewport" content="width=device-width, initial-scale=1, shrink-to-fit=no" />
        <title>AniMatch Aura</title>
        <meta name="theme-color" content="#0E0F13" />
        <meta name="apple-mobile-web-app-title" content="AniMatch Aura" />
        <link rel="icon" href="/favicon.ico" sizes="any" />
        <link rel="apple-touch-icon" sizes="180x180" href="/apple-touch-icon.png" />
        <ScrollViewStyleReset />
        <style dangerouslySetInnerHTML={{ __html: 'body { background-color: #0E0F13; }' }} />
      </head>
      <body>{children}</body>
    </html>
  );
}
