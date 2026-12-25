// Run by release-recovery.test.ts and release-races.test.ts in a process of its own: publishes one copy, and kills itself or waits at one step if it is told to.
import { schema } from '../../admin/example/fixture.ts';
import { writeDelivery } from '../../../internal/publishing/delivery.ts';
import { draftsHost, draftsPool } from '../src/database.ts';
import { loadDesign } from '../src/releases/design.ts';
import { releases } from '../src/releases/gateway.ts';
import { letterOf } from '../src/releases/stages.ts';

const { database, delivery, builds, design, site, intents, step, hold, wait = !step, destination = 'test', rights } = JSON.parse(process.env.CRASH!);
const line = () => new Promise(go => process.stdin.once('data', go));
const die = async (at: string) => { if (at === step) process.kill(process.pid, 'SIGKILL'); if (at === hold) { process.stdout.write('held\n'); await line(); } await new Promise(r => setTimeout(r, 1)); };
const pool = draftsPool(database), kit = releases(draftsHost(pool, async () => {}), { actor: 'kit', name: 'Kit' }, site,
  { destination, delivery: writeDelivery(delivery, die, letterOf(destination)), builds, design: await loadDesign(design, builds), schema, ...(rights ? { folder: delivery } : {}) });
// Told to by a line on its input, so several can start together.
if (wait) { process.stdout.write('ready\n'); await line(); }
const answers = [];
for (const intent of intents) answers.push(await kit.activate(intent).catch(error => ({ status: 'failed', message: String(error) })));
if (!step) process.stdout.write(`${JSON.stringify(answers)}\n`);
await pool.end(); process.stdin.destroy();
