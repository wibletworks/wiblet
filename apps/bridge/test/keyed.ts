// One stage's live side for the tests of its secrets. As a program it does with them what its parent asks, as a plugin's code will, and stops dead where it is told to.
import type { Stage } from '../src/folder.ts';
import { runLive } from '../src/live.ts';
import type { Refusal } from '../../../internal/bridge/link.ts';

const [stage, folder, link, visitors] = process.argv.slice(2) as [Stage, string, string, string], { CA, DIE, FILES, WAIT } = process.env;
const live = await runLive(stage, folder, link, {
  visitors, files: FILES || '/nowhere', way: { ...(CA ? { ca: CA } : {}), ...(WAIT ? { wait: Number(WAIT) } : {}), near: address => address === '127.0.0.1', names: async () => [{ address: '127.0.0.1', family: 4 }] },
  at: moment => { if (DIE === moment) process.kill(process.pid, 'SIGKILL'); },
});
console.log('runs');
process.on('message', ({ n, what, given }: { n: number; what: 'request' | 'sign' | 'isFrom' | 'lacks'; given: any[] }) => {
  const done = what === 'lacks' ? live.lacks(given[0]) : (live.gate[what] as (...all: any[]) => Promise<unknown>)(...given);
  done.then(got => process.send!({ n, got: what === 'request' ? { ...got as object, body: (got as { body: Buffer }).body.toString() } : got }), (error: Refusal) => process.send!({ n, refused: error.refused ?? 'broke', says: error.message }));
});
process.on('disconnect', () => process.exit(0));
