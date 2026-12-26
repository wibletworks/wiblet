import { createHash, randomUUID } from 'node:crypto';
import { existsSync, lstatSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { Refused } from './workspace.mjs';

const MARK = '<!doctype html><!-- Made by wiblet-plugin preview -->';
const part = name => readFileSync(new URL('./screen/' + name, import.meta.url), 'utf8');

/** What the page needs to draw, and nothing else of the package. */
export function previewData({ manifest, pin, registration, pages }) {
  if (!pages) throw new Refused('There are no pages to draw.', 'pages.json', 'Add pages.json. “wiblet-plugin new” makes one to copy.');
  const operations = Object.fromEntries(Object.entries(manifest.operations)
    .filter(([key]) => pages.mcp.candidates.some(c => c.name === pin.id + '.' + key))
    .filter(([, op]) => (op.of ?? op.in) === registration.table));
  return { name: manifest.name, version: pin.version, pages: pages.pages, project: pages.extension?.pages ?? null,
    reg: { site: 'preview', stage: 'Preview', plugin: pin.id, pin: pin.digest, table: registration.table, list: ['form'],
      states: manifest.tables[registration.table].columns.state, operations, publicOperations: registration.exports } };
}

export function writePreview(state) {
  const data = JSON.stringify(previewData(state)).replaceAll('<', '\\u003c');
  const script = part('screen.js').replaceAll('</script', '<\\/script');
  // Only this script may run, and the page can’t reach a network.
  const allow = "default-src 'none'; style-src 'unsafe-inline'; img-src data:; base-uri 'none'; form-action 'none'; script-src 'sha256-" + createHash('sha256').update(script).digest('base64') + "'";
  const html = MARK + '<html lang="en"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="' + allow + '">' +
    '<meta name="viewport" content="width=device-width,initial-scale=1"><title>Plugin preview</title><style>' + part('screen.css') + '</style></head>' +
    '<body><div id="root"></div><script type="application/json" id="plugin">' + data + '</script><script>' + script + '</script></body></html>\n';
  const to = join(state.root, 'preview.html');
  if (existsSync(to) && !(lstatSync(to).isFile() && readFileSync(to, 'utf8').startsWith(MARK)))
    throw new Refused('Another file has this name.', 'preview.html', 'Move or rename it. Nothing was changed.');
  // A new name each time and never an existing one: a link planted in someone's
  // folder must not lead this write to a file elsewhere.
  const temporary = join(state.root, '.preview-' + randomUUID());
  try {
    writeFileSync(temporary, html, { flag: 'wx' });
    renameSync(temporary, to);
  } finally { rmSync(temporary, { force: true }); }
  return to;
}
