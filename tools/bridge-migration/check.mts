import { lab } from './lab.mts';
import { preflight } from './preflight.mts';

if (process.argv.length !== 3 || process.argv[2] !== '--preflight') throw new Error('Use --preflight for a disposable synthetic installation only.');
const fixture = await lab();
try { await preflight(fixture); } finally { fixture.cleanup(); }
