import { readdirSync, readFileSync } from 'node:fs';
import { BRAND_AT } from './at.ts';

const TYPES: { [end: string]: string } = { svg: 'image/svg+xml', png: 'image/png', ico: 'image/x-icon' };
const here = new URL('./', import.meta.url), MANIFEST = `${BRAND_AT}site.webmanifest`;

const files = new Map<string, { type: string; bytes: Uint8Array }>(['marks', 'spots', 'crew', 'scenes', 'site'].flatMap(folder => readdirSync(new URL(`${folder}/`, here)).flatMap(name => {
  const type = TYPES[name.split('.').pop()!];
  return type ? [[`${BRAND_AT}${folder}/${name}`, { type, bytes: readFileSync(new URL(`${folder}/${name}`, here)) }] as const] : [];
})));
/** For someone who puts the admin among their apps. The grounds are the product’s, which are cooler than the brand’s own. */
files.set(MANIFEST, { type: 'application/manifest+json', bytes: Buffer.from(JSON.stringify({
  name: 'Wiblet', short_name: 'Wiblet', start_url: '/workbench/', scope: '/workbench/', display: 'standalone', background_color: '#f5f0e6', theme_color: '#f5f0e6',
  icons: [{ src: 'site/icon-192.png', sizes: '192x192', type: 'image/png' }, { src: 'site/icon-512.png', sizes: '512x512', type: 'image/png' }, { src: 'site/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' }],
})) });

/** For the server. What is at this address, or undefined. Only what was in the folder when it started is ever given out. */
export const brandFile = (path: string) => files.get(path);

/** The tab’s and the app’s icons, for the head of a page of the admin. Never for a customer’s site. */
export const BRAND_HEAD = `<link rel="icon" href="${BRAND_AT}site/favicon.ico" sizes="48x48"><link rel="icon" href="${BRAND_AT}marks/wiblet-small.svg" type="image/svg+xml">`
  + `<link rel="apple-touch-icon" href="${BRAND_AT}site/apple-touch-icon.png"><link rel="manifest" href="${MANIFEST}">`;
