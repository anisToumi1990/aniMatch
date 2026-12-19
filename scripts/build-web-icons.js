#!/usr/bin/env node
/* global __dirname, Buffer */
/**
 * Builds the web favicon and the apple-touch-icon from the fox aura image
 * (assets/auras/png/fox.png): the fox in a dark circle with a thin fox-orange
 * border, like the AuraAvatar on the welcome screen.
 *
 * sharp isn't a project dependency. Run:
 *   npm i --no-save sharp && node scripts/build-web-icons.js
 *
 * Outputs (committed):
 *   assets/images/favicon.png      48x48, transparent corners (app.json web.favicon;
 *                                  `expo export` turns it into dist/favicon.ico)
 *   public/apple-touch-icon.png    180x180, opaque (iOS "Add to Home Screen")
 *   public/icon-192.png, icon-512.png                  manifest icons, purpose "any"
 *   public/icon-maskable-192.png, icon-maskable-512.png  purpose "maskable": the circle
 *                                  stays inside the 80% safe zone Android may crop to
 *   assets/images/icon.png         1024x1024 app icon (app.json icon), opaque, NO alpha:
 *                                  Apple rejects alpha. Ring ~85% of the canvas; iOS rounds the corners
 *   assets/images/adaptive-icon.png  1024x1024 Android foreground, transparent; ring + fox
 *                                  inside the ~61% adaptive-icon safe zone (background colour in app.json)
 *   store/app-store-icon-1024.png  same as icon.png, for the App Store listing
 *   store/play-store-icon-512.png  512x512, opaque, for the Google Play listing
 */
const path = require('path');
const sharp = require('sharp');

const ROOT = path.join(__dirname, '..');
const SOURCE = path.join(ROOT, 'assets/auras/png/fox.png');

// constants/Colors.ts
const BACKGROUND = '#0E0F13'; // Colors.background
const CARD = '#17181F'; // Colors.card (AuraAvatar core)
const FOX = '#D85A30'; // aura color for Fox

const RENDER = 1024;

/**
 * @param {object} o
 * @param {number} o.circle  circle diameter as a share of the canvas
 * @param {number} o.border  border width as a share of the canvas
 * @param {number} o.fox     fox box size as a share of the circle
 * @param {boolean} o.opaque fill the square with the app background
 */
async function render({ circle, border, fox, opaque }) {
  const r = (RENDER * circle) / 2;
  const bw = RENDER * border;
  const c = RENDER / 2;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${RENDER}" height="${RENDER}">
    ${opaque ? `<rect width="100%" height="100%" fill="${BACKGROUND}"/>` : ''}
    <circle cx="${c}" cy="${c}" r="${r - bw / 2}" fill="${CARD}" stroke="${FOX}" stroke-width="${bw}"/>
  </svg>`;

  const foxSize = Math.round(RENDER * circle * fox);
  const foxImage = await sharp(SOURCE)
    .trim()
    .resize(foxSize, foxSize, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } })
    .toBuffer();

  return sharp(Buffer.from(svg))
    .composite([{ input: foxImage, gravity: 'center' }])
    .png()
    .toBuffer();
}

async function write(buffer, size, file) {
  await sharp(buffer).resize(size, size, { kernel: 'lanczos3' }).png({ compressionLevel: 9 }).toFile(path.join(ROOT, file));
  console.log(`wrote ${file} (${size}x${size})`);
}

// Opaque PNG with no alpha channel at all (flatten onto the background, then drop alpha).
async function writeOpaque(buffer, size, file) {
  await sharp(buffer)
    .resize(size, size, { kernel: 'lanczos3' })
    .flatten({ background: BACKGROUND })
    .removeAlpha()
    .png({ compressionLevel: 9 })
    .toFile(path.join(ROOT, file));
  console.log(`wrote ${file} (${size}x${size}, no alpha)`);
}

async function main() {
  // Favicon: circle fills the tab icon, thicker border and bigger fox so it reads at 16 px.
  const favicon = await render({ circle: 1, border: 0.06, fox: 0.74, opaque: false });
  await write(favicon, 48, 'assets/images/favicon.png');

  // apple-touch-icon: iOS rounds the corners itself and shows transparency as black.
  const apple = await render({ circle: 0.86, border: 0.025, fox: 0.68, opaque: true });
  await write(apple, 180, 'public/apple-touch-icon.png');

  // public/manifest.json icons (Android / desktop install). Same look as the apple-touch-icon.
  await write(apple, 192, 'public/icon-192.png');
  await write(apple, 512, 'public/icon-512.png');

  // Maskable: launchers may crop to a circle of 80% of the size, so the whole aura circle
  // (border included) stays inside it.
  const maskable = await render({ circle: 0.76, border: 0.022, fox: 0.68, opaque: true });
  await write(maskable, 192, 'public/icon-maskable-192.png');
  await write(maskable, 512, 'public/icon-maskable-512.png');

  // Store / app icons. Ring well inside the canvas (iOS rounds the corners itself).
  const appIcon = await render({ circle: 0.85, border: 0.025, fox: 0.68, opaque: true });
  await writeOpaque(appIcon, 1024, 'assets/images/icon.png');
  await writeOpaque(appIcon, 1024, 'store/app-store-icon-1024.png');
  await writeOpaque(appIcon, 512, 'store/play-store-icon-512.png');

  // Android adaptive foreground: launchers mask to the inner 66/108 (~61%) of the canvas.
  const adaptive = await render({ circle: 0.6, border: 0.018, fox: 0.68, opaque: false });
  await write(adaptive, 1024, 'assets/images/adaptive-icon.png');
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
