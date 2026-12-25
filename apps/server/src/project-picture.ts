import { SaxesParser } from 'saxes';
import { inspect } from './pictures.ts';

// Project and content files keep their own bytes. This checks the format, not the separate rules for uploads in Media.
export function projectPicture(bytes: Buffer): { type: string; whole: boolean } | undefined {
  if (bytes.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex'))) return raster('image/png');
  if (bytes.subarray(0, 3).equals(Buffer.from('ffd8ff', 'hex'))) return raster('image/jpeg');
  if (bytes.toString('latin1', 0, 4) === 'RIFF' && bytes.toString('latin1', 8, 12) === 'WEBP') return raster('image/webp');
  function raster(type: string) { return { type, whole: inspect(bytes) !== 'damaged' }; }

  // Parse to the end, even when the last child closes itself. No external files or custom entities are resolved.
  let svg = false;
  try {
    const bom = bytes.toString('hex', 0, 2), encoding = bom === 'fffe' ? 'utf-16le' : bom === 'feff' ? 'utf-16be' : 'utf-8';
    const parser = new SaxesParser({ xmlns: true });
    parser.on('opentag', root => {
      if (svg) return;
      if (root.local !== 'svg' || root.uri !== 'http://www.w3.org/2000/svg') throw new Error('Not an SVG');
      svg = true;
    });
    parser.write(new TextDecoder(encoding, { fatal: true }).decode(bytes)).close();
    return svg ? { type: 'image/svg+xml', whole: true } : undefined;
  } catch { return svg ? { type: 'image/svg+xml', whole: false } : undefined; }
}
