import { lab } from './lab.mts';
import { preflight } from './preflight.mts';

import { rehearse } from './restore.mts';

if (process.argv.length !== 3 || !['--preflight', '--rehearse'].includes(process.argv[2]!)) throw new Error('Use --preflight or --rehearse for a disposable synthetic installation only.');
const fixture = await lab();
try {
  const source = await preflight(fixture);
  if (process.argv[2] === '--rehearse') await rehearse(fixture, source);
} finally { fixture.cleanup(); }
