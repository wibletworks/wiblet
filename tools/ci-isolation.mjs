// The recovery fixtures require Docker on a Unix socket and postgres:17.11 locally.
import { run } from './ci-shards.mjs';

run(['apps/bridge/test/job-store.check.ts', 'apps/bridge/test/recovery.check.ts', 'apps/bridge/test/ordinary.check.ts',
  'apps/server/test/ordinary-workflow.check.ts',
  'tools/bridge-migration/guards.test.mjs', 'tools/bridge-migration/startup.test.mjs',
  'tools/upgrade-rehearsal/guards.test.mjs', 'tools/upgrade-rehearsal/transition.test.mjs']);
