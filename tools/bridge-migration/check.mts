import { lab } from './lab.mts';
import { preflight } from './preflight.mts';

import { rehearse } from './restore.mts';

if (process.argv.length !== 3 || !['--preflight', '--rehearse'].includes(process.argv[2]!)) throw new Error('Use --preflight or --rehearse for a disposable synthetic installation only.');
const fixture = await lab();
try {
  const source = await preflight(fixture);
  if (process.argv[2] === '--rehearse') await rehearse(fixture, source);
} catch (error) {
  // Never print child process buffers, SQL or raw service output to the terminal.
  fixture.diagnostics();
  const location = error instanceof Error && error.stack?.match(/(preflight|restore|lab|startup)\.m?js:\d+|(?:preflight|restore|lab)\.mts:\d+/)?.[0];
  throw new Error('Migration rehearsal failed' + (location ? ' in ' + location : ''));
} finally { fixture.cleanup(); }
