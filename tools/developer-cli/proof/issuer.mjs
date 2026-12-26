// Import-only extension for the private supervisor. The assembler supplies its
// existing wire inside the held allocation. No listener, login or migration here.
import * as sdk from '@modelcontextprotocol/client';
import { privateCli } from 'wiblet-dev-rehearsal/oauth.mjs';
import { runOwnerPage } from '../browser/mcp-owner.ts';
import { target } from '../browser/mcp-private-supervisor.ts';
import { checkAllocation, inventory, localPort } from '../browser/mcp-private-wire.ts';

const callback = 'https://agent.example/synthetic-callback';
const need = ok => { if (!ok) throw Error('Issuer evidence refused'); };
const sha = s => typeof s === 'string' && /^[0-9a-f]{64}$/.test(s);

// Evidence is read by the trusted supervisor from the held issuer and audit
// store for this fresh client, never from CLI output or an OAuth claim.
export function verifyEvidence(pin, row, accepted) {
  need(typeof accepted === 'boolean' && row.live === true && row.mfa === true &&
    row.creator === pin.creator && row.agent === pin.agent && row.grant === pin.grant &&
    row.client === 'registered' && row.stage === 'test' && row.site === pin.site &&
    row.installation === pin.installation && row.workspace === pin.workspace &&
    sha(row.test) && sha(row.prod) && row.test !== row.prod &&
    pin.test === row.test && pin.prod === row.prod &&
    row.refresh === 0 && row.consent === Number(accepted) && row.access === Number(accepted) &&
    row.calls === Number(accepted) && row.writes === 0 &&
    row.operation === (accepted ? 'core_diagnostics_health_v1' : null));
}

export function verifyHealth(reply, start, now) {
  need(reply.code === 0);
  const body = JSON.parse(reply.stdout);
  const checked = body.result?.checked;
  need(Number.isSafeInteger(checked) && start <= checked && checked <= now && now < checked + 5000 &&
    reply.stdout === JSON.stringify({ format: 1, ok: true, result: {
      stage: 'test', status: 'healthy', reason: 'probe_ok', checked, expires: checked + 5000,
    } }) + '\n');
}

// Fixed labels survive SDK error masking. Never report Playwright's command,
// callback, console, stderr, raw SQL, credentials or user-provided errors.
export async function freshPage(wire, mark) {
  mark('browser.fresh');
  try {
    const fresh = await wire.fresh();
    need(fresh.page && fresh.context);
    mark('browser.ready');
    return fresh;
  } catch {
    mark('browser.fresh.failed');
    throw Error('Confined browser unavailable');
  }
}

export async function durableDoctor({ supervisor, wire, expected, creator, agent, observe, mark }) {
  try {
    const origin = wire.origin;
    function check() {
      target(supervisor);
      checkAllocation(supervisor.boundary.socket);
      need(origin === wire.origin && localPort(origin) !== localPort(supervisor.control, false));
      supervisor.recheck();
    }
    check();
    inventory();
    const { installation, workspace, site } = supervisor.deployment;
    need(expected.client === 'registered' && expected.email.endsWith('@example.invalid') &&
      expected.destination === [installation, workspace, site, 'test'].join(' / ') &&
      expected.duration === 'Never expires' && creator && creator !== supervisor.first.actor &&
      agent && agent !== creator && /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(expected.grant));
    const { test, prod } = await supervisor.stageEvidence();
    const pin = Object.freeze({ installation, workspace, site, creator, agent, grant: expected.grant, test, prod });
    async function verify(accepted) {
      check();
      const row = await observe(pin);
      verifyEvidence(pin, row, accepted);
      const current = await supervisor.stageEvidence();
      need(current.test === test && current.prod === prod);
      check();
    }
    let previous;
    for (const accept of [false, true]) {
      await verify(false);
      let visited = false, completed = false, exchanges = 0;
      const start = Date.now();
      const reply = await privateCli(['doctor', '--target', 'test', '--json'], {
        kind: 'agent', origin, callback, clientId: 'registered', sdk,
        async exchange(request) {
          check();
          if (request.url === origin + '/api/auth/oauth2/token') need(accept && completed && ++exchanges === 1);
          const response = await wire.request(request);
          check();
          return response;
        },
        async browser(url) {
          check();
          need(!visited);
          visited = true;
          const authorization = new URL(url);
          need(authorization.searchParams.get('scope') === 'mcp');
          const { page, context } = await freshPage(wire, mark);
          if (previous === context) { await context.close(); need(false); }
          previous = context;
          let returned;
          const ok = await runOwnerPage(page, { context, origin, authorization, accept,
            expectedState: authorization.searchParams.get('state'), progress: () => check(),
            async finishAuth(params) { returned = callback + '?' + params; },
          }, expected);
          check();
          need(ok && Boolean(returned) === accept);
          completed = true;
          return returned ?? null;
        },
      });
      need(visited && completed && exchanges === Number(accept));
      await verify(accept);
      if (accept) verifyHealth(reply, start, Date.now());
      else need(reply.code === 1 && JSON.parse(reply.stdout).error.code === 'unavailable');
      mark(accept ? 'cli.health' : 'cli.cancelled');
    }
    return true;
  } catch { return false; }
}
