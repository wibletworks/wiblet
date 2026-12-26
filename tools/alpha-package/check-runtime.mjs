// Necessary integration checks only. Never start a service or issue an approval.
import {existsSync, readFileSync} from 'node:fs';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {root} from './prepare.mjs';

export function gaps(read) {
  const checks = [
    ['compose.yaml', /\[ "\$\$WIBLET_MANAGEMENT" = local-demo \] \|\| exit 64; exec wiblet prepare/],
    ['compose.yaml', /\[ "\$\$WIBLET_MANAGEMENT" = local-demo \] \|\| exit 64; exec wiblet start/],
    ['apps/server/src/wiblet.ts', /const startInstalled = prepareInstalled\(.*process\.env\.WIBLET_PRIVATE_LOOPBACK\);[\s\S]*await ready\(\)[\s\S]*await startInstalled\(.*installationId: state\.id/],
    ['apps/server/src/installed-management.ts', /privateListener\(settings, loopback\)[\s\S]*test\.testForms\.scope\.stage!=='test'[\s\S]*port!==0 \|\| publicPort!==undefined \|\| listen!=='127\.0\.0\.1'/],
    ['apps/server/src/serve.ts', /strictSessions\(accounts,Boolean\(settings\.testForms \|\| settings\.seo\)\)[\s\S]*server\.listen\(settings\.port, settings\.listen \?\? '127\.0\.0\.1'/],
    ['apps/bridge/src/live.ts', /mountedOwner\(owner\)/],
    ['internal/plugin/store.mts', /export async function reopenOff\(/],
    ['internal/bridge/forms-pin.ts', /3fea2e6d39ebb402118eec70571c41c335d0af7847977817334847992f3d9a01/],
  ];
  return checks.filter(([path, expression]) => !expression.test(read(path))).map(([path])=>path);
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const missing = gaps(path=>existsSync(join(root,path)) ? readFileSync(join(root,path),'utf8') : '');
  if (missing.length) {
    console.error('HOLD. Missing reviewed local Test bindings:', missing.join(', '));
    process.exitCode = 1;
  } else console.log('Source markers present. Independent runtime review and isolated smoke still required.');
}
