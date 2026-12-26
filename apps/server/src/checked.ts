import { editable } from './parts.ts';
import { sound, told, worthALook } from './project.ts';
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

/** What `wiblet check` says of a sound project, here and in the developer package. It stops at the first that isn’t. `trusted` as in types.ts: TypeScript reads more than the project, so only its own developer lets it. */
export async function checked(at: string, trusted?: 'trusted-local'): Promise<string> {
  let catalogue = '';
  const p = await sound(at, undefined, lines => { catalogue = components(lines); }), odd = await worthALook(p); keepTypes(p);
  const types = wrongTypes(p, trusted), other = madeFor(at);
  return `${p.name} is sound. ${p.pages.length} ${p.pages.length === 1 ? 'page' : 'pages'} drawn for an editor and for visitors:\n${p.pages.map(g => `  ${g}`).join('\n')}\n${p.schema.ready ? `Drawn again on a site with ${p.schema.ready.map(r => r.label).join(' and ')}, which the design is ready for.\n` : ''}${editable(p)}${catalogue}${odd.length ? `Worth a look. ${odd.length === 1 ? 'This stops' : 'These stop'} no import or update, and ${odd.length === 1 ? 'is probably a mistake' : 'are probably mistakes'}:\n${odd.map(told).join('\n')}\n${odd.some(o => o.line && !/\.json$/.test(o.file)) ? 'If one is as it should be, begin a comment on the line above it with “on purpose”, and check leaves it out.\n' : ''}` : ''}${types?.length ? `TypeScript finds this. It stops no import or update either:\n${types.join('\n')}\n` : ''}${other ? `${other}\n` : ''}Not checked: ${types ? '' : 'types, '}how it looks, accessibility.`;
}
