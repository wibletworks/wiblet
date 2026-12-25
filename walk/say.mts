// A trial branch only: prints pictures into the log.
import { readFileSync, readdirSync } from 'node:fs';
for (const f of readdirSync(process.argv[2]!).filter(f => /^(exhib|no-page|needs|home|home-phone|venue|many|reader|not-found|nothing)/.test(f) && !/stages-\d|home-stages/.test(f))) { const t = readFileSync(`${process.argv[2]}/${f}`).toString('base64'); console.log(`@@ ${f} ${t.length}`); for (let i = 0; i < t.length; i += 4000) console.log(`@@+${t.slice(i, i + 4000)}`); console.log('@@ end'); }
