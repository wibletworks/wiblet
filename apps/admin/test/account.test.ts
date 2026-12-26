import { test } from 'node:test';
import assert from 'node:assert/strict';
import { accountAccess, deviceOf } from '../connected/account-access.ts';

// A stand-in for the transport only. apps/server/test/account.test.ts has the real answers.
const answers = (value: unknown) => accountAccess({ request: async () => { if (value instanceof Error) throw value; return value; } });
const refused = (status: number) => Object.assign(new Error('refused'), { status });

test('where someone is signed in is taken whole or not at all', async () => {
  const one = { current: true, at: '2026-12-24T10:00:00.000Z', until: '2026-12-24T22:00:00.000Z', agent: '' };
  assert.deepEqual([await answers({ sessions: [one] }).read(), await answers({ sessions: [one], authenticator: true }).read()], [{ sessions: [one], authenticator: false }, { sessions: [one], authenticator: true }]);
  for (const odd of [null, {}, { sessions: [{ ...one, at: 'soon' }] }, { sessions: [{ ...one, current: 'yes' }] }, { sessions: [one], authenticator: 'yes' }, refused(503)]) await assert.rejects(answers(odd).read());
});

test('each change says what happened, and anything unclear may have been done', async () => {
  assert.deepEqual(await answers({ status: 'saved', name: 'Ada' }).rename(' Ada '), { status: 'saved', name: 'Ada' });
  assert.deepEqual(await answers(refused(422)).rename(''), { status: 'name' });
  for (const [status, said] of [[403, 'current'], [409, 'authenticator'], [422, 'password'], [429, 'wait'], [503, 'unknown']] as const) assert.equal(await answers(refused(status)).changePassword('a', 'b'), said);
  assert.deepEqual([await answers({ status: 'saved', ended: 2 }).changePassword('a', 'b'), await answers({ status: 'saved', ended: 0 }).signOutOthers()], ['saved', 'saved']);
  for (const odd of [new Error('lost'), null, {}, { status: 'fine' }]) assert.deepEqual([(await answers(odd).rename('a')).status, await answers(odd).changePassword('a', 'b'), await answers(odd).signOutOthers()], ['unknown', 'unknown', 'unknown']);
});

test('a browser is named so that its own person knows it', () => {
  const webkit = 'AppleWebKit/537.36 (KHTML, like Gecko)';
  for (const [agent, name] of [
    [`Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) ${webkit} Chrome/140.0.0.0 Safari/537.36`, 'Chrome on a Mac'], ['Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/19.0 Safari/605.1.15', 'Safari on a Mac'],
    ['Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/19.0 Mobile/15E148 Safari/604.1', 'Safari on an iPhone'], [`Mozilla/5.0 (Linux; Android 15) ${webkit} Chrome/140.0.0.0 Mobile Safari/537.36`, 'Chrome on an Android device'],
    [`Mozilla/5.0 (Windows NT 10.0; Win64; x64) ${webkit} Chrome/140.0.0.0 Safari/537.36 Edg/140.0.0.0`, 'Edge on a Windows computer'], ['Mozilla/5.0 (X11; Linux x86_64; rv:145.0) Gecko/20100101 Firefox/145.0', 'Firefox on a Linux computer'], ['Example/1.0', 'A browser we don’t know'], ['', 'A browser we don’t know'],
  ] as const) assert.equal(deviceOf(agent), name);
});
