import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { STAGES, type Stage } from './folder.ts';
import { keepAll } from './keeper.ts';

// Keeper in a container of its own. `prepare` has put the server's password into its volume. It ends with its container.
const [stage, own = '', folder = '', host = ''] = process.argv.slice(2), stop = new AbortController();
for (const signal of ['SIGINT', 'SIGTERM'] as const) process.on(signal, () => stop.abort());
if (!STAGES.includes(stage as Stage) || !folder || !host || !own) throw new Error('Expected one stage, Keeper and Live folders and a server.');
await keepAll({ host, port: 5432, password: readFileSync(join(own, 'password'), 'utf8').trim() }, { [stage!]: folder }, undefined, { signal: stop.signal });
