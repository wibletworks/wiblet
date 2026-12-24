import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { COLLEAGUE, colleagueLogin, compose, fixtureLogin, localState, startDatabase } from './checkout.ts';
import { addColleague } from './colleague.ts';
import { forServing, setUp } from './database.ts';
import { addFixture, allowCreating, DRAFT, makeOwner, offerChoices, SITE } from './fixture.ts';
import { serve } from './serve.ts';

export { COLLEAGUE, colleagueLogin, compose, fixtureLogin, freePort, localState, startDatabase } from './checkout.ts';

async function main(command: string | undefined) {
  if (command !== 'start' && command !== 'fixture' && command !== 'allow-create' && command !== 'add-choices' && command !== 'make-owner' && command !== 'add-colleague') throw new Error('use start, fixture, allow-create, add-choices, make-owner or add-colleague');
  // The browser check keeps its own copy beside this one.
  const dir = fileURLToPath(new URL(`../../../.wiblet-local/${process.env.WIBLET_LOCAL_COPY ? 'journey/' : ''}`, import.meta.url));
  const state = await localState(dir);
  startDatabase(state);
  await setUp(state.database, state.secret);
  if (command === 'fixture') {
    await addFixture(state.database, state.secret, fixtureLogin(dir));
    console.log(`Synthetic person and empty exhibition ready. Sign-in details: ${join(dir, 'fixture-login.json')}`);
    return;
  }
  if (command === 'allow-create') {
    await allowCreating(state.database, fixtureLogin(dir).email);
    console.log('The synthetic person can create exhibitions.');
    return;
  }
  if (command === 'add-choices') {
    await offerChoices(state.database, fixtureLogin(dir).email);
    console.log('The synthetic person can choose the example pictures and artists.');
    return;
  }
  if (command === 'make-owner') {
    await makeOwner(state.database, fixtureLogin(dir).email);
    console.log('The synthetic person owns the site.');
    return;
  }
  if (command === 'add-colleague') {
    const n = await addColleague(state.database, state.secret, SITE, colleagueLogin(dir));
    console.log(`A second synthetic person ${n ? `can open and edit ${n === 1 ? 'the one exhibition there is' : `all ${n} exhibitions there are`} now` : 'is here, with no exhibition to edit yet'}. Sign-in details: ${join(dir, COLLEAGUE)}`);
    return;
  }
  const running = await serve({ port: Number(process.env.PORT ?? 4320), secret: state.secret, database: forServing(state.database), site: SITE, draft: DRAFT });
  console.log(`Local Workbench: ${running.origin}/workbench/\n${running.workbench ? '' : 'This checkout has no connected Workbench entry yet, so only the API answers.\n'}Stop with Ctrl+C. Drafts are kept.`);
  let stopping = false;
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const) process.on(signal, () => {
    if (stopping) return; stopping = true;
    void running.stop().then(() => compose(state, 'stop', 'db')).then(() => process.exit(0), () => {
      console.error('The database may still be running.'); process.exit(1);
    });
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main(process.argv[2]).catch(error => {
  // Compose and database errors can repeat their input. Give the first line only.
  console.error(String(error?.message ?? error).split('\n')[0]);
  process.exitCode = 1;
});
