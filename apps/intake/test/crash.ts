// Run by serve.test.ts: takes submissions for one stage, and kills itself at one step.
import { takeFor } from '../src/serve.ts';

const { root, stage, step } = JSON.parse(process.env.CRASH!);
const { origin } = await takeFor(root, stage, 0, { at: at => { if (at === step) process.kill(process.pid, 'SIGKILL'); return new Promise(r => setTimeout(r, 1)); } });
process.stdout.write(`${origin}\n`);
