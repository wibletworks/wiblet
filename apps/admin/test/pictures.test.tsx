import { test } from 'node:test';
import assert from 'node:assert/strict';
import { renderToStaticMarkup } from 'react-dom/server';
import type { Connection } from '../connected/connection.ts';
import { pictureConnection, type Added, type Library, type Picture } from '../connected/picture-connection.ts';
import { arranged, found, libraryOf, renamed, unfinished, usedIn, type Show } from '../connected/picture-library.tsx';
import { settleWords } from '../connected/picture-words.ts';
import { pictureRoute, PicturesScreen } from '../connected/pictures.tsx';
import { swap } from '../connected/replace.ts';
import { fit, prepare, Unusable, type Draw } from '../connected/shrink.ts';
import { nameOf, Uploads } from '../connected/uploads.ts';
import { ImageValue, PictureLibrary } from '../src/ui/ImageValue.tsx';
import type { Body, DraftGateway, SaveRequest, SaveResult } from '../src/index.ts';

const settle = () => new Promise(r => setTimeout(r, 5));
const picture = (more: Partial<Picture> = {}): Picture => ({ id: 'sea', label: 'Low tide', credit: 'Iris Calloway', alt: 'Two boats.', revision: 0, uses: [], ...more });
const SEA = 'data:image/png;base64,AAAA';

// ---- Requests ----

/** Answers in place of the connection, which has its own tests. */
function wire(answer: (path: string, sent: any) => unknown) {
  const asks: { path: string; sent: any }[] = [];
  return { asks, pictures: pictureConnection({ exchange: async (path, sent) => { asks.push({ path, sent }); const a = await answer(path, sent); if (a instanceof Error) throw a; return Array.isArray(a) ? { status: a[0], said: a[1] } : { status: 200, said: a }; } }) };
}
test('a list in any other shape is no list', async () => {
  const good: Library = { mayAdd: true, pictures: [picture({ uses: [{ id: 'tides', collection: 'exhibition', field: 'cover', title: '' }], width: 4, height: 3, bytes: 90, at: '2026-12-24T10:15:00Z', by: 'Jo' }), picture({ id: 'bank' })] };
  assert.deepEqual(await wire(() => good).pictures.list(), good);
  for (const odd of [[503, {}], null, {}, { ...good, mayAdd: 'yes' }, { mayAdd: true, pictures: [{ ...picture(), id: '../x' }] }, { mayAdd: true, pictures: [{ ...picture(), uses: [{ id: 'a' }] }] }, { mayAdd: true, pictures: [{ ...picture(), at: 'soon' }] }, new Error('offline')])
    await assert.rejects(wire(() => odd).pictures.list(), JSON.stringify(odd));
});
test('pictures are read a few at a time, each once, and asked for again after no answer', async () => {
  const waiting: (() => void)[] = [], w = wire(path => new Promise(ok => waiting.push(() => ok({ id: path.split('/').at(-1), src: SEA }))));
  const reads = ['a', 'b', 'c', 'd', 'e', 'f', 'a'].map(id => w.pictures.read(id));
  await settle(); assert.deepEqual(w.asks.map(a => a.path), ['a', 'b', 'c', 'd'].map(id => `/api/pictures/${id}`));
  for (let done = 0; done < 6; done++) { waiting[done]!(); await settle(); }
  assert.deepEqual(await Promise.all(reads), Array(7).fill(SEA)); assert.equal(w.asks.length, 6);
  await w.pictures.read('a'); assert.equal(w.asks.length, 6);
  let up = false; const later = wire(() => up ? { id: 'sea', src: SEA } : [503, {}]);
  await assert.rejects(later.pictures.read('sea')); up = true; assert.equal(await later.pictures.read('sea'), SEA);
  for (const odd of [[404, {}], { id: 'bank', src: SEA }, { id: 'sea', src: 'https://elsewhere.test/x.png' }]) await assert.rejects(wire(() => odd).pictures.read('sea'));
});
test('adding says what happened, and only a clear answer is one', async () => {
  const file = new Blob(['x']), add = (a: unknown) => wire(() => a).pictures.add(file, 'Tide & sand', 'op-1');
  const w = wire(() => [201, { id: 'new', label: 'x' }]); assert.deepEqual(await w.pictures.add(file, 'Tide & sand', 'op-1'), { status: 'added', id: 'new' });
  assert.deepEqual(w.asks, [{ path: '/api/pictures?name=Tide+%26+sand&operationId=op-1', sent: { file } }]);
  for (const [a, said] of [[[422, { error: 'kind', message: 'Not a picture.' }], { status: 'refused', message: 'Not a picture.' }], [[409, { error: 'mismatch' }], { status: 'refused' }], [[403, { error: 'denied' }], { status: 'denied' }],
    [[403, { error: 'wrong-origin' }], { status: 'unknown' }], [[503, {}], { status: 'unknown' }], [[201, {}], { status: 'unknown' }], [new Error('offline'), { status: 'unknown' }]] as const) assert.deepEqual(await add(a), said, JSON.stringify(a));
});
test('a correction sends the words and what they were read at', async () => {
  const words = { label: 'Port', credit: '', alt: '' }, w = wire(() => ({ status: 'saved', revision: 2 }));
  assert.deepEqual(await w.pictures.correct('sea', 1, { ...picture(), ...words }), { status: 'saved' }); assert.deepEqual(w.asks[0], { path: '/api/pictures/sea', sent: { json: { base: 1, ...words } } });
  assert.deepEqual(await wire(() => ({ status: 'invalid', issues: { label: 'Give this a name.', alt: 7 } })).pictures.correct('sea', 1, words), { status: 'invalid', issues: { label: 'Give this a name.' } });
  for (const odd of [new Error('offline'), [503, {}], { status: 'fine' }]) assert.deepEqual(await wire(() => odd).pictures.correct('sea', 1, words), { status: 'unknown' });
});

// ---- Files ----

/** A browser that writes these types, and files as large as `size` says. */
const browser = (types: string[], size: (w: number, h: number, type: string, q?: number) => number) => {
  const drawn: string[] = [], draw: Draw = async (w, h, type, q) => { drawn.push(`${w}x${h} ${type.slice(6)}${q ? ` ${q}` : ''}`); return new Blob([new Uint8Array(size(w, h, type, q))], { type: types.includes(type) ? type : 'image/png' }); };
  return { drawn, draw };
};
test('a picture is made no longer than 2400 pixels, and only as much worse as it takes', async () => {
  const small = browser(['image/webp'], () => 400_000), made = await fit({ width: 6000, height: 4000 }, small.draw, () => assert.fail('nobody asked'));
  assert.deepEqual([small.drawn, made.type], [['2400x1600 webp 0.86'], 'image/webp']);
  const same = browser(['image/webp'], () => 10); await fit({ width: 300, height: 1 }, same.draw, () => false); assert.deepEqual(same.drawn, ['300x1 webp 0.86'], 'a small one is never made larger');
  const busy = browser(['image/webp'], (w, _h, _t, q) => w === 2400 ? 1_500_000 : Math.round(2_000_000 * q!)); await fit({ width: 1600, height: 2400 }, busy.draw, () => false);
  assert.deepEqual(busy.drawn, ['1600x2400 webp 0.86', '1600x2400 webp 0.76', '1600x2400 webp 0.64', '1600x2400 webp 0.5'], 'exactly 1 MB is small enough');
  const huge = browser(['image/webp'], w => w * 500); await fit({ width: 4800, height: 4800 }, huge.draw, () => false); assert.equal(huge.drawn.at(-1), '1800x1800 webp 0.86');
  await assert.rejects(fit({ width: 900, height: 900 }, browser(['image/webp'], () => 2_000_000).draw, () => false), Unusable);
});
test('without WebP it is a JPEG, or a PNG if it has transparent parts', async () => {
  const jpeg = browser(['image/jpeg'], () => 10); assert.equal((await fit({ width: 10, height: 10 }, jpeg.draw, () => false)).type, 'image/jpeg'); assert.deepEqual(jpeg.drawn, ['10x10 webp 0.86', '10x10 jpeg 0.86']);
  const png = browser(['image/jpeg'], w => w > 1500 ? 1_000_001 : 10); assert.equal((await fit({ width: 2000, height: 10 }, png.draw, () => true)).type, 'image/png'); assert.deepEqual(png.drawn.filter(d => /png/.test(d)), ['2000x10 png', '1500x8 png']);
  await assert.rejects(fit({ width: 9, height: 9 }, async () => null, () => false), Unusable);
});
test('a drawing goes to the server as it is, and what is to know about it is said beside it', async () => {
  const plan = new File(['<svg/>'], 'plan.SVG'); assert.equal(await prepare(plan), plan);
  await assert.rejects(prepare(new File([new Uint8Array(4_000_001)], 'map.svg')), /larger than 4 MB/); await assert.rejects(prepare(new File(['x'], 'map.svgz')), /compressed/);
  const uploads = new Uploads({ prepare, pictures: { add: async () => ({ status: 'added', id: 'plan', words: true }) } }); uploads.add([plan]);
  while (uploads.get()[0]!.state !== 'added') await settle();
  assert.match(uploads.get()[0]!.note!, /turn the text into outlines/);
});
test('files go one after another, and one with no answer is asked about again with the same ID', async () => {
  const sent: string[][] = [], answers: Added[] = [{ status: 'added', id: 'one' }, { status: 'unknown' }, { status: 'denied' }, { status: 'added', id: 'two' }]; let preparing = 0, most = 0;
  const uploads = new Uploads({ prepare: async f => { most = Math.max(most, ++preparing); await settle(); preparing--; if (f.name === 'odd.txt') throw new Unusable('Not a picture.'); if (f.name === 'bug.png') throw new Error('x'); return f; },
    pictures: { add: async (_, name, id) => { sent.push([name, id]); return answers.shift()!; } } });
  const states = () => uploads.get().map(u => [u.name, u.state]), wait = async () => { while (uploads.get().some(u => ['waiting', 'preparing', 'sending'].includes(u.state))) await settle(); };
  const keys = uploads.add(['Low tide.jpg', 'odd.txt', 'bug.png', 'Two.png'].map(n => new File(['x'], n)));
  assert.deepEqual(states(), [['Low tide', 'waiting'], ['odd', 'waiting'], ['bug', 'waiting'], ['Two', 'waiting']]);
  await wait(); assert.deepEqual(states(), [['Low tide', 'added'], ['odd', 'refused'], ['bug', 'refused'], ['Two', 'unclear']]); assert.equal(most, 1);
  assert.equal(uploads.get()[1]!.problem, 'Not a picture.'); assert.doesNotMatch(uploads.get()[2]!.problem!, /^x/);
  uploads.clear(); assert.deepEqual(states(), [['Two', 'unclear']], 'that one can still be asked about');
  uploads.again(keys[3]!); uploads.again(keys[3]!); await wait(); assert.deepEqual(states(), [['Two', 'unclear']], 'being refused a repeat says nothing about the first');
  uploads.again(keys[3]!); await wait(); assert.deepEqual([states(), uploads.get()[0]!.id], [[['Two', 'added']], 'two']);
  assert.deepEqual(sent, [['Low tide', keys[0]], ['Two', keys[3]], ['Two', keys[3]], ['Two', keys[3]]]);
  assert.deepEqual(['IMG_20.jpeg', 'Tides', '.png', ' a\nb .webp', `${'x'.repeat(300)}.png`].map(n => nameOf(n)), ['IMG_20', 'Tides', 'Picture', 'a b', 'x'.repeat(200)]);
});

// ---- Finding and replacing ----

test('search looks through name, credit and description, in any case and without accents', () => {
  const all = [picture(), picture({ id: 'bank', label: 'Café at dusk', credit: '', alt: '', uses: [{ id: 'tides', field: 'cover', title: '' }] })], ids = (words: string, show?: Show) => found(all, words, show).map(p => p.id);
  assert.deepEqual([ids(''), ids(' iris BOATS '), ids('cafe'), ids('tide dusk'), ids('', 'not-used'), ids('cafe', 'not-used'), ids('', 'no-description'), ids('iris', 'no-description')], [['sea', 'bank'], ['sea'], ['bank'], [], ['sea'], [], ['bank'], []]);
});
test('search finds a picture by what uses it, as far as this person can see its name', () => {
  const all = [picture(), picture({ id: 'bank', uses: [{ id: 'tides', field: 'cover', title: 'Tïdes' }] }), picture({ id: 'pier', uses: [{ id: 'hidden', field: 'cover', title: '' }] })];
  assert.deepEqual(['tides', 'tides iris', 'hidden'].map(w => found(all, w).map(p => p.id)), [['bank'], ['bank'], []]);
  assert.deepEqual([...all, picture({ uses: [...all[1]!.uses, ...all[2]!.uses] })].map(usedIn), ['Not used', 'Used in Tïdes', 'Used in 1 place', 'Used in 2 places']);
});

test('each order puts those it can’t tell last, and leaves those that are alike by name', () => {
  const use = (id: string) => ({ id, field: 'cover', title: id }), all = [picture({ id: 'a' }), picture({ id: 'b', at: '2026-12-24T10:15:00Z', bytes: 90 }), picture({ id: 'c', uses: [use('x')] }), picture({ id: 'd', at: '2026-12-25T10:15:00Z', bytes: 40, uses: [use('x'), use('y')] })];
  assert.deepEqual((['new', 'name', 'used', 'large'] as const).map(o => arranged(all, o).map(p => p.id).join('')), ['dbac', 'abcd', 'dcab', 'bdac']);
});

test('a filter has an address of its own, which no picture can take', () => {
  assert.deepEqual(['#/media', '#/media/sea', '#/media/~not-used', '#/media/~not-used/sea', '#/media/not-used', '#/media/~odd'].map(at => { const { show, id, base } = pictureRoute(at); return [show, id, base]; }), [
    [undefined, '', '#/media'], [undefined, 'sea', '#/media'], ['not-used', '', '#/media/~not-used'], ['not-used', 'sea', '#/media/~not-used'], [undefined, 'not-used', '#/media'], [undefined, '~odd', '#/media']]);
});
test('the address it had as Pictures still leads there, and no other address changes', () => {
  assert.deepEqual(['#/pictures', '#/pictures/sea', '#/pictures/~not-used/sea'].map(renamed), ['#/media', '#/media/sea', '#/media/~not-used/sea']);
  for (const at of ['', '#/media', '#/media/pictures', '#/pictures-of-1920', '#/in/pictures', '#/in/pictures/sea']) assert.equal(renamed(at), at);
});

test('two people’s corrections go together, unless they are about the same words', () => {
  const base = { label: 'Sea', credit: '', alt: '' }, settled = (typed: object, theirs: object) => settleWords(base, { ...base, ...typed }, { ...base, ...theirs });
  assert.deepEqual(settled({ alt: 'Two boats.' }, { credit: 'Iris Calloway' }), { words: { label: 'Sea', credit: 'Iris Calloway', alt: 'Two boats.' }, clash: [] });
  assert.deepEqual(settled({ label: 'Port' }, { label: 'Harbour' }), { words: { label: 'Port', credit: '', alt: '' }, clash: ['label'] }, 'nobody’s words are dropped without asking');
  assert.deepEqual(settled({ label: 'Port' }, { label: 'Port' }).clash, []); assert.deepEqual(settled({}, { label: 'Port' }).words.label, 'Port');
});

/** One draft, whose saves are answered from a list. */
function draft(body: Body, answers: (SaveResult | 'lost')[] = [], more: { readOnly?: string[]; moves?: Body } = {}) {
  const saves: SaveRequest[] = []; let revision = 3, now = body;
  const gateway: DraftGateway = { read: async draftId => ({ status: 'ok', draft: { draftId, revision, body: now, readOnly: more.readOnly ?? [] } }),
    save: async r => { saves.push(r); const a = answers.shift() ?? { status: 'saved', revision: revision + 1 }; if (a === 'lost') throw new Error('lost'); if (a.status === 'stale') { revision++; now = { ...now, ...more.moves }; } return a; } };
  return { gateway, saves };
}
const SWAP = { entry: 'tides', field: 'cover', from: 'sea', to: 'port' }, cover = { asset: 'sea', alt: 'Two boats.', crop: { x: 1, y: 2, zoom: 150 } };
test('replacing keeps the description and everything else, and drops the framing', async () => {
  const d = draft({ title: 'Tides', cover, thumb: { asset: 'sea' } });
  assert.deepEqual(await swap(d.gateway, SWAP), { status: 'saved' });
  const [{ operationId, ...sent }] = d.saves as [SaveRequest]; assert.ok(operationId);
  assert.deepEqual(sent, { draftId: 'tides', baseRevision: 3, body: { title: 'Tides', cover: { asset: 'port', alt: 'Two boats.' }, thumb: { asset: 'sea' } } });
  const bare = draft({ cover: { asset: 'sea' } }); await swap(bare.gateway, SWAP); assert.deepEqual(bare.saves[0]!.body, { cover: { asset: 'port' } });
});
test('it never undoes what someone else did meanwhile', async () => {
  const typed = draft({ title: 'Tides', cover }, [{ status: 'stale' }], { moves: { title: 'High water' } });
  assert.deepEqual(await swap(typed.gateway, SWAP), { status: 'saved' });
  assert.deepEqual([typed.saves[1]!.baseRevision, typed.saves[1]!.body.title, typed.saves[0]!.operationId === typed.saves[1]!.operationId], [4, 'High water', false], 'their title goes along');
  const other = draft({ cover }, [{ status: 'stale' }], { moves: { cover: { asset: 'bank' } } }); assert.deepEqual(await swap(other.gateway, SWAP), { status: 'moved' }); assert.equal(other.saves.length, 1);
  assert.deepEqual(await swap(draft({ cover }, [{ status: 'stale' }, { status: 'stale' }, { status: 'stale' }]).gateway, SWAP), { status: 'changed' });
  for (const now of [null, { asset: 'bank' }, 'sea']) assert.deepEqual(await swap(draft({ cover: now }).gateway, SWAP), { status: 'moved' });
});
test('each refusal and each lost answer is told apart, and a repeat is the same request', async () => {
  for (const d of [draft({ title: 'x' }), draft({ cover }, [], { readOnly: ['cover'] }), draft({ cover }, [{ status: 'invalid', issues: { cover: 'no' } }]), draft({ cover }, [{ status: 'denied' }])]) assert.deepEqual(await swap(d.gateway, SWAP), { status: 'denied' });
  assert.deepEqual(await swap({ read: async () => { throw new Error('offline'); }, save: async () => assert.fail() }, SWAP), { status: 'unknown' });
  const d = draft({ cover }, ['lost', 'lost', { status: 'saved', revision: 4 }]), first = await swap(d.gateway, SWAP); assert.ok(first.status === 'unknown' && first.again);
  const second = await swap(d.gateway, SWAP, first.again); assert.deepEqual(second, first);
  assert.deepEqual(await swap(d.gateway, SWAP, first.again), { status: 'saved' }); assert.deepEqual([d.saves[1], d.saves[2]], [d.saves[0], d.saves[0]]);
  // It was never stored, and the draft has moved on: then it is done afresh. Being denied the repeat settles nothing.
  const late = draft({ cover }, ['lost', { status: 'stale' }]), lost = await swap(late.gateway, SWAP) as { again: SaveRequest }; assert.deepEqual(await swap(late.gateway, SWAP, lost.again), { status: 'saved' }); assert.notEqual(late.saves[2]!.operationId, lost.again.operationId);
  assert.deepEqual(await swap(draft({ cover }, [{ status: 'denied' }]).gateway, SWAP, lost.again), { status: 'unknown', again: lost.again });
});

test('leaving asks about pictures on their way and words that aren’t saved, and about nothing else', () => {
  const link = { exchange: () => new Promise(() => {}) } as unknown as Connection;
  assert.equal(unfinished(link), false); const { typed, uploads } = libraryOf(link); assert.equal(unfinished(link), false);
  typed.set('sea', { words: { label: 'Sea', credit: '', alt: '' }, base: picture(), clash: [] }); assert.equal(unfinished(link), true); typed.delete('sea'); assert.equal(unfinished(link), false);
  uploads.add([new File(['x'], 'sea.png', { type: 'image/png' })]); assert.equal(unfinished(link), true);
});

// ---- What is drawn before anything has been read ----

test('the screen draws, and the field has its list with and without a library', () => {
  const link = { exchange: () => new Promise(() => {}), keep: () => ({ load: () => 'gone' }) } as unknown as Connection;
  assert.match(renderToStaticMarkup(<PicturesScreen link={link} at="#/media" adds place={() => ({ href: '#', field: '', kind: '' })} />), /<h1>Media<\/h1>.*<option value="new" selected="">.*Reading the media….*wb-waiting/s);
  const field = { id: 'cover', label: 'Cover image', type: 'image' as const, options: [{ value: 'sea', label: 'Sea' }] };
  const drawn = (locked: boolean, library: React.ContextType<typeof PictureLibrary>) => renderToStaticMarkup(<PictureLibrary value={library}><ImageValue left={{}} field={field} value={{ asset: 'sea' }} missing="Not available" locked={locked} common={{}} set={() => {}} /></PictureLibrary>);
  assert.match(drawn(false, null), /Reading the picture….*<select/s); assert.doesNotMatch(drawn(false, null), /Choose or add/);
  assert.match(drawn(false, o => `Choose or add for ${o.field}, now ${o.chosen}`), /<\/select>Choose or add for cover, now sea<label/); assert.doesNotMatch(drawn(true, () => 'Choose or add'), /Choose or add/);
  // A suggested description begins one that has none, and never replaces what someone wrote.
  const picked = (value: Body, asset: string, alt?: string) => { let to: unknown; renderToStaticMarkup(<PictureLibrary value={o => { o.onPick(asset, alt); return null; }}><ImageValue left={{}} field={field} value={value} missing="" locked={false} common={{}} set={v => { to = v; }} /></PictureLibrary>); return to; };
  assert.deepEqual([picked({}, 'port', 'Boats.'), picked({ alt: 'Mine.' }, 'port', 'Boats.'), picked({ asset: 'sea', alt: 'Mine.', crop: { x: 1, y: 2, zoom: 150 } }, 'port', 'Boats.'), picked({ asset: 'sea', alt: 'Mine.' }, 'port'), picked({ asset: 'sea', alt: 'Mine.' }, 'sea', 'Boats.')],
    [{ asset: 'port', alt: 'Boats.' }, { asset: 'port', alt: 'Mine.' }, { asset: 'port', alt: 'Boats.' }, { asset: 'port' }, { asset: 'sea', alt: 'Mine.' }]);
});
