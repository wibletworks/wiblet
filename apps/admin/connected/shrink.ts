/** The longest side a picture keeps, and what the server takes for one. */
const LONGEST = 2400, MOST = 1_000_000, QUALITIES = [.86, .76, .64, .5];

/** Why a file can’t be used, for the person who chose it. */
export class Unusable extends Error {}
/** Draws the picture at this size and gives it as a file. A browser that can’t write this type gives another one, or nothing. */
export type Draw = (width: number, height: number, type: 'image/webp' | 'image/jpeg' | 'image/png', quality?: number) => Promise<Blob | null>;

/** The picture as a file the server takes: no longer than it has to be, as good as fits, and WebP where the browser can. */
export async function fit({ width, height }: { width: number; height: number }, draw: Draw, transparent: () => boolean): Promise<Blob> {
  for (let scale = Math.min(1, LONGEST / Math.max(width, height)); scale * Math.max(width, height) >= 1; scale *= .75) {
    const w = Math.max(1, Math.round(width * scale)), h = Math.max(1, Math.round(height * scale));
    const best = async (type: 'image/webp' | 'image/jpeg' | 'image/png', qualities: (number | undefined)[]): Promise<Blob | 'other' | null> => {
      for (const q of qualities) { const made = await draw(w, h, type, q); if (made?.type !== type) return 'other'; if (made.size <= MOST) return made; }
      return null;
    };
    let made = await best('image/webp', QUALITIES);
    // A JPEG has no transparent parts: they would come out black.
    if (made === 'other') made = transparent() ? await best('image/png', [undefined]) : await best('image/jpeg', QUALITIES);
    if (made === 'other') break;
    if (made) return made;
  }
  throw new Unusable('This browser couldn’t make it small enough. Make it smaller in another program first.');
}

/** Turns a chosen photograph the right way up and makes it small enough. Only what can be seen is left: the camera’s details, such as the place, are not. */
export async function prepare(file: File): Promise<Blob> {
  if (/\.svgz$/i.test(file.name)) throw new Unusable('This SVG is compressed. Export it again as an ordinary SVG.');
  // A drawing has no pixels to make fewer of. The server takes the drawing out of it and leaves the rest.
  if (/svg/i.test(file.type) || /\.svg$/i.test(file.name)) { if (file.size > 4_000_000) throw new Unusable('This SVG is larger than 4 MB. Export it again without what your drawing program keeps for itself, or save it as a PNG.'); return file; }
  const picture = await createImageBitmap(file, { imageOrientation: 'from-image' }).catch(() => { throw new Unusable('This browser can’t open it as a picture. Use a PNG, JPEG or WebP file.'); });
  try {
    const canvas = document.createElement('canvas'), pen = canvas.getContext('2d');
    if (!pen) throw new Unusable('This browser couldn’t draw it. Close other tabs, then try again.');
    let drawn = '';
    return await fit(picture, (width, height, type, quality) => {
      if (drawn !== `${width} ${height}`) {
        canvas.width = width; canvas.height = height; drawn = `${width} ${height}`;
        pen.imageSmoothingQuality = 'high'; pen.drawImage(picture, 0, 0, width, height);
      }
      return new Promise(done => { canvas.toBlob(done, type, quality); });
    }, () => { const { data } = pen.getImageData(0, 0, canvas.width, canvas.height); for (let i = 3; i < data.length; i += 4) if (data[i]! < 255) return true; return false; });
  } finally { picture.close(); }
}
