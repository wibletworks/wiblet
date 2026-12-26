import { DatabaseSync } from 'node:sqlite';
import { store } from '../../tools/analytics-fixture/store.mts';
import { declaration } from './reference.mts';

if (!process.send || !process.argv[2]) throw Error('Test worker only');
const db = new DatabaseSync(process.argv[2], { timeout: 100 });
const [scope, page, , revision, source] = JSON.parse(String(db.prepare('SELECT binding FROM analytics_target').get()!.binding));
const [publisher, id, version, digest, contract] = JSON.parse(source);
const stage = store(db, declaration, scope, page, { publisher, id, version, digest, contract }, revision, () => 1);
process.on('message', ({ ref, service, stop }) => {
  if (stop === 'uncommitted') {
    db.function('interrupt_worker', () => process.exit(77));
    db.exec(`CREATE TEMP TRIGGER interrupt AFTER UPDATE OF captured ON main.analytics_sources
      WHEN NEW.captured=1 BEGIN SELECT interrupt_worker(); END`);
  }
  const status = ref === undefined ? stage.next(service) : stage.deliver(ref, service);
  if (stop === 'committed' && status === 'captured') process.exit(78);
  process.send!(status);
});
process.send('ready');
