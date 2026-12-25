// A made-up form for the tests, until plugins bring real ones. As a program it is one stage's live side with that form, and stops dead where it is told to.
import type { Acts } from '../src/acts.ts';
import type { Stage } from '../src/folder.ts';
import { runLive } from '../src/live.ts';

export const TABLE = 'CREATE TABLE IF NOT EXISTS live.trial (receipt uuid PRIMARY KEY, form text NOT NULL, message text NOT NULL, rush boolean NOT NULL)';
export const trial: Acts = {
  trial: {
    check: ({ message = '', name = '' }) => message.trim() ? { fine: true } : { fine: false, form: [{ name: 'name', label: 'Your name' }, { name: 'message', label: 'Message', long: true, wrong: `Write something first${name ? `, ${name}` : ''}.` }] },
    async run(client, { fields, form }, { receipt, rush }) {
      if (fields.message === 'break') throw new Error('it broke');
      await client.query('INSERT INTO live.trial (receipt, form, message, rush) VALUES ($1, $2, $3, $4)', [receipt, form, fields.message, rush]);
      if (fields.message === 'crowd') await client.query('SELECT pg_sleep(0.1)');
      if (fields.message === 'slow') await client.query('SELECT pg_sleep(1.5)');
    },
  },
};

if (import.meta.main) {
  const [stage, folder, link, visitors] = process.argv.slice(2) as [Stage, string, string, string];
  await runLive(stage, folder, link, { visitors, acts: trial, at: moment => { if (process.env.DIE === moment) process.kill(process.pid, 'SIGKILL'); } });
  console.log('runs');
  process.on('disconnect', () => process.exit(0));
}
