import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import type { Collection, SiteContent } from '../connected/connection.ts';
import { onSite } from '../connected/on-site.ts';
import type { Template } from '../connected/site-code/template.ts';
import { settled } from '../connected/site-preview.ts';
import { useAround, useKept, useWhole } from '../connected/use-site-code.ts';
import { later } from './directly.ts';

// As much of a document as React needs to keep a component that draws nothing. What a screen reads at each of its drawings is all that counts here.
const nowhere = { nodeType: 1, nodeName: 'DIV', tagName: 'DIV', namespaceURI: 'http://www.w3.org/1999/xhtml', addEventListener() {}, removeEventListener() {}, appendChild() {}, removeChild() {}, firstChild: null, childNodes: [], textContent: '' } as Record<string, unknown>;
nowhere.ownerDocument = { nodeType: 9, addEventListener() {}, removeEventListener() {}, activeElement: null, defaultView: globalThis, documentElement: nowhere };
Object.assign(globalThis, { window: globalThis, document: nowhere.ownerDocument, HTMLIFrameElement: class {} });
const { createRoot } = await import('react-dom/client');

const collections: Collection[] = [{ id: 'work', label: 'Work', plural: 'Works', main: true, owner: 'project', nameField: 'title', mayAdd: true, fields: [{ id: 'title', label: 'Title', type: 'text' }, { id: 'room', label: 'Room', type: 'text' }] }];
const site = (title: string): SiteContent => ({ mark: title, names: {}, entries: { tides: { collection: 'work', revision: 1, body: { title, room: null } } } });
const template: Template = { pages: records => Object.entries(records).filter(([, b]) => b.title !== 'off').map(([id]) => ({ path: `/${id}`, label: 'Its own page' })), render: ({ records }) => ({ html: Object.values(records).map(b => b.title).join(), occurrences: [] }) };
const moment = () => new Promise(ok => setTimeout(ok, 15));

const roots: { unmount(): void }[] = []; after(() => { for (const r of roots) r.unmount(); });
test('what a screen knows stays until as much is known of something newer, and never goes back', async () => {
  const { code, settle } = later(template), seen: string[] = [], root = createRoot(nowhere as unknown as Element); roots.push(root);
  function Screen({ content }: { content: SiteContent }) {
    const all = useWhole(code, collections, content), said = useKept(all === undefined ? undefined : settled(all, () => `${onSite(all, collections, 'work').own}, room ${all?.facts.shows('room')}`)?.said), { around, content: of } = useAround(code, collections, content, { id: 'tides', collection: 'work' }) ?? {};
    seen.push([content.mark, all && (all.records.tides!.title as string), said, around && `${around.home} of ${of!.mark}`].map(String).join(' | ')); return null;
  }
  const news = () => [...new Set(seen.splice(0))];
  root.render(<Screen content={site('One')} />); await moment(); assert.deepEqual(news(), ['One | undefined | undefined | undefined']);
  await settle(); const first = news(); assert.equal(first.at(-1), 'One | One | all, room false | /tides of One'); assert.ok(first.every(s => !s.includes('room undefined')), 'nothing is said before all of it is known');
  root.render(<Screen content={site('Two')} />); await moment(); assert.deepEqual(news(), ['Two | One | all, room false | /tides of One'], 'the newer isn’t known yet');
  await settle(); const then = news(); assert.equal(then.at(-1), 'Two | Two | all, room false | /tides of Two'); assert.ok(then.every(s => !s.includes('undefined')), String(then));
  root.render(<Screen content={site('off')} />); await settle(); assert.equal(news().at(-1), 'off | off | none, room false | undefined of off');
  const drawings = seen.length; await settle(); assert.equal(seen.length, drawings, 'and then it is quiet'); code.end();
});
