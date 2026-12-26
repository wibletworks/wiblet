import { checkPersonalPlan } from '../internal/bridge/personal-plan.ts';

async function input(): Promise<unknown> {
  if (process.argv.length !== 3 || process.argv[2] !== '-') return null;
  try {
    let json = '';
    for await (const chunk of process.stdin.setEncoding('utf8')) {
      json += chunk;
      if (json.length > 16384) return null;
    }
    // This schema has no whitespace in any legal string. Round-trip before
    // accepting a record so duplicate fields cannot disappear during parsing.
    const value = JSON.parse(json);
    return JSON.stringify(value) === json.replace(/[ \r\n\t]/g, '') ? value : null;
  } catch { return null; }
}

const result = checkPersonalPlan(await input());
console.log(JSON.stringify(result));
if (!result.ok) {
  const exits = { invalid_plan: 2, owner_required: 3, revoked: 3, expired: 4, changed_request: 4 };
  process.exitCode = exits[result.error];
}
