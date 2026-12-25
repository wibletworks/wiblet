import { mkdirSync, rmSync } from 'node:fs';
import { createServer, type Socket } from 'node:net';
import { dirname } from 'node:path';
import { LIMITS, room } from './ask.ts';

// For Docker: draws for the admin in a container that has no network, no secret and no volume but the one with this socket. Each question gets a
// program of its own, so a page without an end holds up nobody else’s.

const AT_ONCE = 2;
export async function serveRoom(socket: string) {
  const waiting: { line: Socket; until: number }[] = []; let busy = 0;
  const next = () => {
    if (busy >= AT_ONCE) return;
    const first = waiting.shift();
    if (!first) return;
    const { line, until } = first, left = until - Date.now();
    if (line.destroyed || left <= 0) { line.destroy(); return next(); }
    busy++;
    const child = room(left / 1000);
    // One that can’t even start can say both that it failed and that it closed, and has no pipes when too many files are open. It gives its place back once.
    let over = false;
    const end = () => { if (over) return; over = true; busy--; line.end(); next(); };
    child.once('close', end).once('error', end);
    if (!child.stdin || !child.stdout) return;
    line.pipe(child.stdin); child.stdout.pipe(line);
    line.once('close', () => { child.kill('SIGKILL'); child.stdout.resume(); }); // Nobody reads what it says any more.
  };
  const server = createServer({ allowHalfOpen: true }, line => {
    line.on('error', () => line.destroy());
    // First how long whoever asks will wait. The other end can be gone without this one hearing of it, and nobody’s page may keep a place for longer.
    const begin = () => { const ms = line.read(4) as Buffer | null; if (!ms) return; line.off('readable', begin); waiting.push({ line, until: Date.now() + Math.min(ms.readUInt32BE(), LIMITS.seconds * 1000) }); next(); };
    line.on('readable', begin);
  });
  mkdirSync(dirname(socket), { recursive: true, mode: 0o700 }); rmSync(socket, { force: true });
  await new Promise<void>((ok, no) => { server.once('error', no); server.listen(socket, ok); });
  return { stop: () => new Promise<void>(done => { for (const { line } of waiting) line.destroy(); server.close(() => done()); }) };
}

if (import.meta.main) {
  const { stop } = await serveRoom(process.argv[2]!);
  for (const signal of ['SIGINT', 'SIGTERM'] as const) process.on(signal, () => { void stop(); setTimeout(() => process.exit(0), 500); });
}
