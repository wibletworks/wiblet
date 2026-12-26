// One local host owns the authenticated session. The child never receives a grant or database.
import { createInterface } from 'node:readline';
import { once } from 'node:events';

if (!process.send) throw Error('Missing private host channel');
for await (const line of createInterface({ input: process.stdin, crlfDelay: Infinity })) {
  const reply = once(process, 'message');
  process.send(line);
  const [result] = await reply;
  if (typeof result === 'string') process.stdout.write(result + '\n');
}
process.disconnect();
