import { editable } from './parts.ts';
import { sound, tidy, told, worthALook, type Project } from './project.ts';
import { keepTypes, wrongTypes } from './types.ts';
import { madeFor } from './version.ts';

// The room is untrusted. Keep diagnostic lines bounded and terminal controls out of the report.
function components(lines: unknown): string {
  if (!Array.isArray(lines) || !lines.length) return '';
  const safe = lines.slice(0, 200).filter((line): line is string => typeof line === 'string' && line.length <= 400
    && /^(Alias|Variant|Placement|Observed) [-a-zA-Z0-9_./%,= ]+$/.test(line));
  return 'Components seen in sample renders. Other uses may exist.\n' + safe.map(line => '  ' + line + '\n').join('')
    + (safe.length < lines.length ? '  Some component details were omitted.\n' : '');
}

/** Whatever a change to a file can reach, by the file: those that take it in first, then those that take in one of these. */
export function usedBy({ imports }: Project['uses']): Map<string, string[]> {
  const by = new Map<string, string[]>();
  for (const [file, takes] of Object.entries(imports)) for (const taken of takes) by.set(taken, [...by.get(taken) ?? [], file]);
  // A set goes on with what is added while it is gone through, so files that take in each other end too.
  return new Map([...by.keys()].sort().map(file => { const all = new Set([...by.get(file)!].sort()); for (const user of all) for (const more of [...by.get(user) ?? []].sort()) if (more !== file) all.add(more); return [file, [...all]]; }));
}
const MOST = 200, short = (files: string[]) => files.slice(0, 20).map(file => tidy(file).slice(0, 200)).join(', ') + (files.length > 20 ? ` and ${files.length - 20} more` : '');
function files(uses: Project['uses']): string {
  const all = [...usedBy(uses)], none = uses.unknown.length ? `  Can’t be followed: ${short(uses.unknown)}. An import there is worked out while the code runs, so look there for what else it takes in.\n` : '';
  if (!all.length && !none) return '';
  return `Files that use each file, directly or through another:\n${all.slice(0, MOST).map(([file, by]) => `  ${tidy(file).slice(0, 200)}: ${short(by)}\n`).join('')}${all.length > MOST ? `  ${all.length - MOST} more files were omitted.\n` : ''}${none}`;
}

/** What `wiblet check` says of a sound project, here and in the developer package. It stops at the first that isn’t. `trusted` as in types.ts: TypeScript reads more than the project, so only its own developer lets it. */
export async function checked(at: string, trusted?: 'trusted-local'): Promise<string> {
  let catalogue = '';
  const p = await sound(at, undefined, lines => { catalogue = components(lines); }), odd = await worthALook(p); keepTypes(p);
  const types = wrongTypes(p, trusted), other = madeFor(at);
  return `${p.name} is sound. ${p.pages.length} ${p.pages.length === 1 ? 'page' : 'pages'} drawn for an editor and for visitors:\n${p.pages.map(g => `  ${g}`).join('\n')}\n${p.schema.ready ? `Drawn again on a site with ${p.schema.ready.map(r => r.label).join(' and ')}, which the design is ready for.\n` : ''}${editable(p)}${catalogue && catalogue + files(p.uses)}${odd.length ? `Worth a look. ${odd.length === 1 ? 'This stops' : 'These stop'} no import or update, and ${odd.length === 1 ? 'is probably a mistake' : 'are probably mistakes'}:\n${odd.map(told).join('\n')}\n${odd.some(o => o.line && !/\.json$/.test(o.file)) ? 'If one is as it should be, begin a comment on the line above it with “on purpose”, and check leaves it out.\n' : ''}` : ''}${types?.length ? `TypeScript finds this. It stops no import or update either:\n${types.join('\n')}\n` : ''}${other ? `${other}\n` : ''}Not checked: ${types ? '' : 'types, '}how it looks, accessibility.`;
}
