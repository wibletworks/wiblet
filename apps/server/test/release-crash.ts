// Run by release-recovery.test.ts in a process of its own: publishes one copy and kills itself at one step.
import { schema } from '../../admin/example/fixture.ts';
import { writeDelivery } from '../../../internal/publishing/delivery.ts';
import { draftsHost, draftsPool } from '../src/database.ts';
import { loadDesign } from '../src/releases/design.ts';
import { releases } from '../src/releases/gateway.ts';

const { database, delivery, builds, design, site, intent, step } = JSON.parse(process.env.CRASH!);
const die = async (at: string) => { if (at === step) process.kill(process.pid, 'SIGKILL'); await new Promise(r => setTimeout(r, 1)); };
await releases(draftsHost(draftsPool(database), async () => {}), { actor: 'kit', name: 'Kit' }, site,
  { destination: 'test', delivery: writeDelivery(delivery, die), builds, design: await loadDesign(design, builds), schema }).activate(intent);
