import { spawn } from 'node:child_process';

// Reads a commit out of a bare repository, as a list of names and bytes. Nothing here writes a file.

export type Why = 'link' | 'submodule' | 'lfs' | 'large' | 'name';
/** Something that a repository has and a site can’t use. */
export interface Left { name: string; why: Why }
/** One line of a commit’s files. `file` is an ordinary one. */
export interface Listed { name: string; id: string; size: number; file: boolean; why?: Why }

/** The name of a file that can be written anywhere: no way up, nothing of Git’s, nothing that a disk or a person reads as something else. */
export const isName = (name: string): boolean => name.length <= 500 && !/[\p{C}\p{Zl}\p{Zp}\\:*?"<>|\ufffd]/u.test(name) && name.split('/').every(p => p !== '' && p !== '.' && p !== '..' && Buffer.byteLength(p) <= 250 && !/[ .]$/.test(p) && !/^\.git/i.test(p) && !/^git~\d/i.test(p) && !/^(?:con|prn|aux|nul|conin\$|conout\$|(?:com|lpt)[\d¹²³]) *(?:\.|$)/i.test(p));
/** What a Mac or Windows takes a name for. */
const alike = (name: string) => name.normalize('NFC').replaceAll('ẞ', 'ß').toUpperCase().toLowerCase().normalize('NFC');
/** Not a part of a site, and not worth a word: what begins with a dot, and packages, which a site can’t use. */
const quiet = (name: string) => /(?:^|\/)(?:\.(?!\.)|node_modules(?:\/|$))/.test(name);
/** How a name is said to people when it can’t be used. */
const said = (name: string) => name.replace(/[\p{C}\p{Zl}\p{Zp}]/gu, '·').slice(0, 200).replace(/[\ud800-\udbff]$/, ''); // Never half a character.
/** How many folders a file can be in, with its own name. */
const DEEP = 40;
const POINTER = 'version https://git-lfs.github.com/spec/';

/** The programs that were started and haven’t ended. Each leads a group, so that what it starts ends with it. */
export const groups = new Set<number>();
function lines(command: string[], objects: string, env: NodeJS.ProcessEnv, over: AbortSignal) {
  const child = spawn('git', ['-C', objects, '-c', 'core.fsmonitor=false', ...command], { stdio: ['pipe', 'pipe', 'ignore'], env, detached: true }); if (child.pid) groups.add(child.pid);
  const end = () => { try { process.kill(-child.pid!, 'SIGKILL'); } catch { /* It has ended. */ } }; if (over.aborted) end(); over.addEventListener('abort', end, { once: true });
  child.once('close', () => { over.removeEventListener('abort', end); groups.delete(child.pid!); }).on('error', () => {}); child.stdin.on('error', () => {});
  return Object.assign(child, { end });
}

/** All of a commit’s files with their sizes, read as they come, so a list without an end ends here. */
export async function listOf(objects: string, env: NodeJS.ProcessEnv, over: AbortSignal, id: string, most: number): Promise<Listed[]> {
  const child = lines(['ls-tree', '-r', '-z', '--long', '--full-tree', id], objects, env, over), found: Listed[] = []; let rest = Buffer.alloc(0), read = 0;
  child.stdin.end();
  try {
    for await (const part of child.stdout as AsyncIterable<Buffer>) {
      if ((read += part.length) > 16_000_000) throw new RangeError('list');
      rest = Buffer.concat([rest, part]);
      for (let at = rest.indexOf(0); at >= 0; at = rest.indexOf(0)) {
        const [, mode, kind, oid, size, name] = /^(\d{6}) (\w+) ([0-9a-f]{40,64}) +(\d+|-)\t([^]*)$/.exec(rest.toString('utf8', 0, at)) ?? []; rest = rest.subarray(at + 1);
        if (!name) throw new RangeError('list');
        if (found.length >= most) throw new RangeError('list');
        const why: Why | undefined = kind === 'commit' ? 'submodule' : mode === '120000' ? 'link' : !isName(name) ? 'name' : undefined;
        found.push({ name, id: oid!, size: Number(size) || 0, file: !why && kind === 'blob' && /^100/.test(mode!), ...(why ? { why } : {}) });
      }
    }
    over.throwIfAborted();
    if (rest.length || await ended(child) !== 0) throw new Error('list');
    return found;
  } finally { child.end(); }
}
const ended = (child: ReturnType<typeof lines>) => new Promise<number | null>(ok => { if (child.exitCode !== null || child.signalCode !== null) ok(child.exitCode); else child.once('close', ok); });

/** The day of a commit, as its own text has it. Nothing that depends on it is decided. */
export const commitOf = (text: Buffer): string => { const [, seconds] = /^committer [^\n]*> (\d{1,11}) [+-]\d{4}$/m.exec(text.toString('utf8', 0, 100_000).split('\n\n')[0]!) ?? []; const at = new Date(Number(seconds ?? 0) * 1000); return Number.isNaN(at.getTime()) ? new Date(0).toISOString() : at.toISOString(); };

export function ask(objects: string, env: NodeJS.ProcessEnv, over: AbortSignal) {
  const one = async (command: string[], most: number): Promise<Buffer> => {
    const child = lines(command, objects, env, over), parts: Buffer[] = []; let size = 0; child.stdin.end();
    for await (const part of child.stdout as AsyncIterable<Buffer>) { if ((size += part.length) > most) { child.end(); throw new RangeError(command[0]); } parts.push(part); }
    over.throwIfAborted(); if (await ended(child) !== 0) throw new Error(command[0]);
    return Buffer.concat(parts);
  };
  /** The files that a site can use, and what was left out of those that might matter to it. Sizes are looked at before anything is read. */
  const files = async (all: Listed[], limits: { files: number; bytes: number; each: number }): Promise<{ names: string[]; bytes: Buffer[]; left: Left[] }> => {
    const left: Left[] = [], take: Listed[] = [], files = new Set<string>(), folders = new Set<string>(); let sum = 0;
    for (const f of all) {
      if (quiet(f.name)) continue;
      // Before any work on its name: there can be 20,000 of these, each as deep as a name is long.
      const no = f.why ?? (!f.file ? 'name' : f.size > limits.each ? 'large' : f.name.split('/', DEEP + 1).length > DEEP ? 'name' : undefined); if (no) { left.push({ name: said(f.name), why: no }); continue; }
      // Two that a Mac or Windows would take for one can’t both be written.
      const same = alike(f.name), above = same.split('/').slice(0, -1).map((_, i, all) => all.slice(0, i + 1).join('/')), clash = files.has(same) || folders.has(same) || above.some(a => files.has(a));
      if (clash) { left.push({ name: said(f.name), why: 'name' }); continue; }
      files.add(same); for (const a of above) folders.add(a); take.push(f); if (take.length > limits.files || (sum += f.size) > limits.bytes) throw new RangeError('files');
    }
    const child = lines(['cat-file', '--batch'], objects, env, over), names: string[] = [], bytes: Buffer[] = [];
    child.stdin.end(take.map(f => `${f.id}\n`).join(''));
    let rest = Buffer.alloc(0); const parts: Buffer[] = []; let held = 0;
    const from = (child.stdout as AsyncIterable<Buffer>)[Symbol.asyncIterator]();
    const have = async (n: number) => { while (rest.length + held < n) { const { value, done } = await from.next(); if (done) throw new Error('cat-file'); parts.push(value); held += value.length; } if (held) { rest = Buffer.concat([rest, ...parts.splice(0)]); held = 0; } };
    try {
      for (const f of take) {
        const head = Buffer.from(`${f.id} blob ${f.size}\n`); await have(head.length + f.size + 1);
        if (!rest.subarray(0, head.length).equals(head)) throw new Error('cat-file');
        const body = Buffer.from(rest.subarray(head.length, head.length + f.size)); rest = rest.subarray(head.length + f.size + 1);
        // Only a note on where the file is, in another store that isn’t asked.
        if (body.length < 1024 && body.toString('latin1', 0, POINTER.length) === POINTER) { left.push({ name: said(f.name), why: 'lfs' }); continue; }
        names.push(f.name); bytes.push(body);
      }
    } finally { child.end(); }
    return { names, bytes, left: left.slice(0, 200) };
  };
  return Object.assign(one, { files });
}
