// Unmounted. The authenticated host supplies a fresh reader per route and authority revision.
// This limits what the native screen accepts. The server must authorize each request itself.
import { addressOf, readNavigation, routeOf, viewOf, type Asks, type Place } from '../src/plugin-navigation.ts';

type FormsRead = Asks | { v: 1; stage: 'test'; action: 'records'; page: string; thing: string }
  | { v: 1; stage: 'test'; action: 'detail'; page: string; thing: string; ref: string };
export type Submission = { ref: string; version: number; values: { state: string; message?: string } };

const opaque = (x: unknown): x is string => typeof x === 'string' && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(x);
export function installedFormsRoute(hash: string) {
  const at = routeOf(hash);
  return at && at.plugin === 'forms' && at.stage === 'test' && !at.settings && addressOf(at) === hash &&
    (at.page === null ? !at.tab && !at.open : at.page === 'one' && at.thing !== null && (!at.open || opaque(at.open))) ? at : null;
}

export type InstalledFormsHost = {
  current(): boolean;
  // Same-origin, authenticated, bounded compact JSON. Reject redirects, cacheable or non-JSON responses.
  read(request: string, signal: AbortSignal): Promise<string>;
};
function exact(x: unknown, keys: string): x is Record<string, unknown> {
  return !!x && typeof x === 'object' && !Array.isArray(x) && Object.keys(x).length === keys.split(',').length && Object.keys(x).sort().join() === keys;
}
function need(ok: unknown): asserts ok { if (!ok) throw Error('Unavailable'); }
const unavailable = () => ({ v: 1, status: 'unavailable' });

export function installedFormsReader(hash: string, host: InstalledFormsHost) {
  const route = installedFormsRoute(hash);
  if (!route) return null;
  const at = route;
  const abort = new AbortController();
  let place: Place | undefined, selected: { ref: string; version: number; state: string } | undefined;
  let busy = false, listed = false;
  function close() {
    place = selected = undefined;
    abort.abort();
  }
  async function ask(input: unknown): Promise<unknown> {
    try {
      need(!busy && !abort.signal.aborted && host.current());
      busy = true;
      const q = structuredClone(input) as FormsRead;
      need(q.v === 1 && q.stage === 'test');
      if (q.action === 'menu') {
        need(exact(q, 'action,stage,v'));
        place = selected = undefined;
        listed = false;
      } else {
        need(place && (q.action === 'records' || q.action === 'detail') &&
          q.page === place.page && q.thing === place.thing);
        if (q.action === 'records') need(!listed && exact(q, 'action,page,stage,thing,v'));
        else need(q.action === 'detail' && selected && q.ref === selected.ref && exact(q, 'action,page,ref,stage,thing,v'));
      }
      const wire = await host.read(JSON.stringify(q), abort.signal);
      need(!abort.signal.aborted && host.current() && typeof wire === 'string' && wire.length <= 131072 &&
        new TextEncoder().encode(wire).length <= 131072);
      const data: unknown = JSON.parse(wire);
      need(JSON.stringify(data) === wire);
      if (q.action === 'menu') {
        const nav = readNavigation(data, at);
        need(nav && !nav.settings && nav.stages.length === 1 && nav.stages[0] === 'test' &&
          nav.groups.every(g => g.items.every(p => p.page === 'one' && p.thing && !p.under && !p.settings &&
            p.tabs.length > 0 && !p.actions.length && p.read.id === 'forms.read' && p.read.right === 'read' && p.read.version === 1)));
        const target = viewOf(nav, at)?.place;
        need(target);
        place = target;
      } else {
        const detail = q.action === 'detail';
        need(place && exact(data, 'cursor,page,projection,rows,stage,status,thing,v') && data.v === 1 &&
          data.status === 'ok' && data.cursor === null && data.stage === 'test' && data.page === q.page &&
          data.thing === q.thing && data.projection === (detail ? 'detail' : 'summary') &&
          Array.isArray(data.rows) && (detail ? data.rows.length === 1 : data.rows.length <= 25));
        const refs = new Set<string>();
        for (const row of data.rows) {
          need(exact(row, 'ref,values,version') && opaque(row.ref) && !refs.has(row.ref) &&
            typeof row.version === 'number' && Number.isSafeInteger(row.version) && row.version > 0 &&
            exact(row.values, detail ? 'message,state' : 'state'));
          refs.add(row.ref);
          const { state, message } = row.values;
          need(typeof state === 'string' && place.tabs.some(t => t.id === state));
          if (detail) {
            need(selected && row.ref === selected.ref && row.version === selected.version && state === selected.state &&
              typeof message === 'string' && message.length <= 65536);
            selected = undefined;
          } else if (row.ref === at.open && state === (at.tab ?? place.tabs[0]?.id)) {
            selected = { ref: row.ref, version: row.version, state };
          }
        }
        listed = true;
      }
      return data;
    } catch {
      close();
      return unavailable();
    } finally { busy = false; }
  }
  // Only the selected record in the active tab can ask for a message.
  async function submissions(): Promise<Submission[]> {
    need(place && place.thing);
    const target = { page: place.page, thing: place.thing };
    const result = await ask({ v: 1, stage: at.stage, action: 'records', ...target }) as { rows?: Submission[] };
    need(result.rows && host.current() && !abort.signal.aborted);
    const rows = result.rows.filter(row => row.values.state === (at.tab ?? place?.tabs[0]?.id));
    if (at.open) {
      const index = rows.findIndex(row => row.ref === at.open);
      need(index >= 0);
      const detail = await ask({ v: 1, stage: at.stage, action: 'detail', ...target, ref: at.open }) as { rows?: Submission[] };
      need(detail.rows?.[0] && host.current() && !abort.signal.aborted);
      rows[index] = detail.rows[0];
    }
    return rows;
  }
  return { ask, submissions, close };
}
