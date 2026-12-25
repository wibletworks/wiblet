import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { STAGES } from './folder.ts';
import { keepAll } from './keeper.ts';

// Keeper in a container of its own. `prepare` has put the server's password into its volume. It ends with its container.
const [own = '', lives = '', host = ''] = process.argv.slice(2), stop = new AbortController();
for (const signal of ['SIGINT', 'SIGTERM'] as const) process.on(signal, () => stop.abort());
await keepAll({ host, port: 5432, password: readFileSync(join(own, 'password'), 'utf8').trim() }, Object.fromEntries(STAGES.map(stage => [stage, join(lives, stage)])), undefined, { signal: stop.signal });
