// Run by intake.test.ts: fetches submissions as a running server does, and kills itself at one step of one receipt.
import { draftsPool } from '../src/database.ts';
import { keepIntake } from '../src/intake.ts';

const { database, site, intake, step, attempt } = JSON.parse(process.env.CRASH!);
keepIntake(draftsPool(database), async () => site, intake, (at, one) => { if (at === step && one === attempt) process.kill(process.pid, 'SIGKILL'); });
