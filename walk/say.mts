import { readdirSync, readFileSync } from 'node:fs'; import { join } from 'node:path';
const dir = process.argv[2]!, only = process.argv[3] ? new RegExp(process.argv[3]) : /./;
for (const f of readdirSync(dir).filter(f => f.endsWith('.png') && only.test(f))) { const t = readFileSync(join(dir, f)).toString('base64'); console.log(`@@ ${f}`); for (let i = 0; i < t.length; i += 8000) console.log(`@@+${t.slice(i, i + 8000)}`); console.log('@@ end'); }
