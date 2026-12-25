import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { fileURLToPath } from 'node:url';
import type { ActResult, Candidate, Intent } from '../../admin/src/release-contracts.ts';
import type { StageId } from '../src/releases/stages.ts';
import { SITE } from './release-world.ts';
import { stagesWorld, type StagesWorld } from './stages-world.ts';

// Several servers on one database and one set of folders, each a process of its own. Each test goes on from the one before.
let w: StagesWorld;
const started: ReturnType<typeof spawn>[] = [];
before(async () => { w = await stagesWorld('races'); await w.drafts(); await w.publish(await w.frozen('test', w.everything())); await w.publish(await w.brought('test', 'production')); await w.publish(await w.brought('test', 'dev')); });
after(async () => { for (const child of started) child.kill('SIGKILL'); await w?.stop(); });

function server(stage: StageId, intents: Intent[], { step, hold }: { /** It is killed there. */ step?: string; /** It waits there for another line. */ hold?: string } = {}) {
  const child = spawn(process.execPath, [fileURLToPath(new URL('./release-crash.ts', import.meta.url))], { stdio: ['pipe', 'pipe', 'inherit'],
    env: { ...process.env, CRASH: JSON.stringify({ database: w.database, delivery: w.folders[stage], builds: w.builds, design: w.design.id, site: SITE, intents, step, hold, wait: true, destination: stage, rights: true }) } });
  started.push(child); let said = ''; child.stdout.on('data', d => { said += d; });
  const ended = once(child, 'close'), says = async (word: string) => { while (!said.includes(`${word}\n`)) await once(child.stdout, 'data'); };
  return { ended, ready: says('ready'), held: () => says('held'), go: () => child.stdin.write('go\n'),
    answers: async (): Promise<ActResult[]> => { assert.deepEqual(await ended, [0, null]); return JSON.parse(said.trim().split('\n').at(-1)!); } };
}
/** They begin at the same moment. */
async function together(...servers: ReturnType<typeof server>[]) { await Promise.all(servers.map(s => s.ready)); for (const s of servers) s.go(); return Promise.all(servers.map(s => s.answers())); }
let day = 0;
const date = () => `2027-02-${String(1 + day++ % 28).padStart(2, '0')}`;
const next = async (stage: StageId) => w.approve(await w.correct(stage, 'opens', date()));
const history = async (stage: StageId) => (await w.admin.query('SELECT generation::int, candidate FROM releases.activations WHERE destination = $1 ORDER BY generation', [stage])).rows as { generation: number; candidate: string }[];
/** The folder and the record agree, and nothing is missing in between. */
async function whole(stage: StageId) {
  const live = await w.live(stage), rows = await history(stage);
  assert.deepEqual(rows.map(r => r.generation), rows.map((_, i) => i)); assert.equal(rows.at(-1)!.generation, live.generation); assert.equal(rows.at(-1)!.candidate, live.approved!.candidateId);
  return live;
}

test('two servers publish two approved copies of one release at the same moment: one wins, the other is told, on every round', async () => {
  const won = [0, 0];
  for (let round = 0; round < 8; round++) {
    const before = (await w.live('production')).generation, [a, b] = [await next('production'), await next('production')];
    const [[one], [two]] = await together(server('production', [w.intent(a)]), server('production', [w.intent(b)])) as [ActResult[], ActResult[]];
    assert.deepEqual([one!.status, two!.status].sort(), ['applied', 'changed'], JSON.stringify([one, two]));
    const winner = one!.status === 'applied' ? a : b, loser = winner === a ? b : a; won[winner === a ? 0 : 1]!++;
    const live = await whole('production');
    assert.deepEqual([live.generation, live.approved!.candidateId], [before + 1, winner.id]);
    // Not later either.
    assert.match((await w.as('kit').activate(w.intent(loser)) as { message: string }).message, /Production has moved on/);
    assert.equal((await w.live('production')).generation, before + 1);
  }
  console.log(`won: ${won.join(' and ')}`);
});

/** Everything that Test has. Going back a release counts as Production’s own change, so each line says so. */
const all = async () => { const b = (await w.between('test', 'production'))!; return w.brought('test', 'production', { choices: [...b.kept, ...b.choose].map(({ recordId, fieldId }) => ({ recordId, fieldId, take: 'source' as const })) }); };

test('a correction races what is brought from Test, and an approval from before the same bytes came back doesn’t count', async () => {
  for (let round = 0; round < 3; round++) {
    await w.publish(await w.correct('test', 'closes', `2027-04-${10 + round}`));
    const was = await w.live('production'), brought = await w.approve(await all()), corrected = await next('production');
    const [[one], [two]] = await together(server('production', [w.intent(brought)]), server('production', [w.intent(corrected)])) as [ActResult[], ActResult[]];
    assert.deepEqual([one!.status, two!.status].sort(), ['applied', 'changed']);
    await whole('production');
    // Back to exactly what it was. The bytes are the ones the loser started from, and the release isn’t.
    await w.publish(await w.made(await w.as('jo').restore({ operationId: w.op(), destinationId: 'production', expectedGeneration: was.generation + 1, releaseId: was.releaseId, part: 'all', removes: [], note: '' })));
    assert.equal((await w.live('production')).bundle, was.bundle);
    const loser = one!.status === 'applied' ? corrected : brought;
    assert.match((await w.as('kit').activate(w.intent(loser)) as { message: string }).message, /Production has moved on/);
  }
});

test('one stage’s server is killed at each step while another is at that step: each stage comes back with its own truth', { timeout: 120_000 }, async () => {
  for (const [dying, going] of [['test', 'production'], ['production', 'test'], ['dev', 'production']] as [StageId, StageId][]) for (const step of ['staged', 'recorded', 'checked', 'switched']) {
    const [a, b] = [await next(dying), await next(going)], i = w.intent(a), before = await w.live(dying), page = await w.page(dying), other = server(going, [w.intent(b)], { hold: step }), cut = server(dying, [i], { step });
    // The other one is in the middle of its publishing from before this one begins until after it is killed.
    await Promise.all([other.ready, cut.ready]); other.go(); await other.held(); cut.go();
    assert.deepEqual(await cut.ended, [null, 'SIGKILL'], step); other.go(); assert.deepEqual(await other.answers(), [{ status: 'applied' }], `${dying} at ${step}`);
    const out = step === 'switched', live = await w.live(dying);
    assert.deepEqual([live.generation, live.bundle !== before.bundle], [before.generation + (out ? 1 : 0), out], `${dying} at ${step}`);
    if (!out) assert.equal(await w.page(dying), page, 'visitors keep every byte');
    assert.equal((await whole(going)).approved!.candidateId, b.id);
    // Nobody knows until someone asks, and then it is final.
    assert.deepEqual(await w.as('kit').operation(i.operationId), out ? { status: 'applied', candidateId: a.id } : { status: 'not-applied' });
    await whole(dying);
    const late = await w.as('kit').activate(i);
    assert.equal(late.status, out ? 'applied' : 'changed');
    assert.equal((await w.live(dying)).generation, before.generation + (out ? 1 : 0), 'the late request changes nothing');
  }
});

test('six servers publish on three stages at once, and every stage has a whole line of releases of its own', async () => {
  const stages: StageId[] = ['dev', 'test', 'production'], copies = Object.fromEntries(await Promise.all(stages.map(async s => [s, [await next(s), await next(s)]]))) as { [s in StageId]: Candidate[] };
  const before = await Promise.all(stages.map(s => w.live(s))), answers = await together(...stages.flatMap(s => copies[s].map(c => server(s, [w.intent(c)]))));
  for (const [n, s] of stages.entries()) {
    assert.deepEqual([answers[2 * n]![0]!.status, answers[2 * n + 1]![0]!.status].sort(), ['applied', 'changed'], s);
    const live = await whole(s); assert.equal(live.generation, before[n]!.generation + 1); assert.ok(copies[s].some(c => c.id === live.approved!.candidateId));
  }
});
