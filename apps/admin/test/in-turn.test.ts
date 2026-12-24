import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AGAIN, inTurn, unlessOut } from '../src/in-turn.ts';

/** Lets every answer that is ready arrive. */
const settle = () => new Promise(done => setImmediate(done));

test('questions are asked one at a time, and one that is wanted twice meanwhile is asked once', async () => {
  const asked: string[] = [], answers: ((yes: boolean) => void)[] = [], t = inTurn(id => { asked.push(id); return new Promise(ok => answers.push(ok)); });
  t.want(['a', 'b']); t.want(['b']); t.want(['a']); assert.deepEqual(asked, ['a']);
  answers.shift()!(true); await settle(); assert.deepEqual(asked, ['a', 'b']);
  answers.shift()!(true); await settle(); assert.deepEqual(asked, ['a', 'b', 'a'], 'something may have happened since the first was asked');
  answers.shift()!(true); await settle(); assert.equal(answers.length, 0);
});

test('each one without an answer is asked again by itself, unless someone asked sooner', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const asked: string[] = []; let down = ['a', 'b'];
  const turns = inTurn(async id => { asked.push(id); return !down.includes(id); });
  turns.want(['a', 'b']); await settle();
  t.mock.timers.tick(AGAIN - 1); await settle(); assert.deepEqual(asked, ['a', 'b']);
  t.mock.timers.tick(1); await settle(); assert.deepEqual(asked.splice(0), ['a', 'b', 'a', 'b'], 'both, and not only the last one');
  down = ['b']; turns.want(['a']); await settle(); assert.deepEqual(asked.splice(0), ['a']);
  t.mock.timers.tick(AGAIN); await settle(); assert.deepEqual(asked.splice(0), ['b'], 'the one that was answered isn’t asked for nothing');
  turns.end(); t.mock.timers.tick(AGAIN); await settle(); assert.deepEqual(asked, []);
});

test('what is read again and again leaves out whatever still waits for its last answer', async () => {
  const asked: string[] = [], out: { [id: string]: () => void } = {}, read = unlessOut(id => { asked.push(id); return new Promise(ok => { out[id] = ok; }); });
  read(['dev', 'test']); read(['dev', 'test']); assert.deepEqual(asked, ['dev', 'test']);
  out.test!(); await settle(); read(['dev', 'test']); assert.deepEqual(asked, ['dev', 'test', 'test']);
});
