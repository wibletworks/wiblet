import { useEffect, useRef, useState } from 'react';
import type { Line } from './release-connection.ts';

type Item = { name: string; description: string; kind: 'read' | 'change' };
type Answer = { version: string; results: Item[] };
type Request = { query: string } | { open: string; version: string };

export async function findCommands(line: Pick<Line, 'request'>, request: Request): Promise<Answer | null> {
  try {
    const reply = await line.request('/api/release/commands', request) as Answer & { stage: string; workspace: string; status: string };
    if (reply.status !== 'ready' || reply.stage !== 'test' || reply.workspace !== 'main' ||
        typeof reply.version !== 'string' || !/^[a-f0-9]{64}$/.test(reply.version) ||
        !Array.isArray(reply.results) || reply.results.length > 11 ||
        !reply.results.every(item => typeof item.name === 'string' && /^core_test_release_[a-z_]+_v1$/.test(item.name) &&
          typeof item.description === 'string' && item.description.length <= 1000 && ['read', 'change'].includes(item.kind)) ||
        new Set(reply.results.map(item => item.name)).size !== reply.results.length) return null;
    if ('open' in request && (reply.version !== request.version || reply.results.length !== 1 ||
        reply.results[0]?.name !== request.open)) return null;
    return { version: reply.version, results: reply.results.map(({ name, description, kind }) => ({ name, description, kind })) };
  } catch { return null; }
}

export function ReleaseCommands({ line }: { line: Pick<Line, 'request'> }) {
  const [query, setQuery] = useState('');
  const [answer, setAnswer] = useState<Answer | null>();
  const [pending, setPending] = useState(false);
  const [selected, setSelected] = useState(false);
  const turn = useRef(0);
  const told = useRef<HTMLParagraphElement>(null);
  function clear() {
    turn.current++;
    setAnswer(undefined);
    setPending(false);
    setSelected(false);
  }
  useEffect(() => {
    clear();
    setQuery('');
    const hide = () => { if (document.hidden) clear(); };
    document.addEventListener('visibilitychange', hide);
    return () => { turn.current++; document.removeEventListener('visibilitychange', hide); };
  }, [line]);
  async function request(input: Request) {
    clear();
    const mine = turn.current;
    setPending(true);
    const found = await findCommands(line, input);
    if (turn.current !== mine) return;
    setPending(false);
    setSelected('open' in input);
    setAnswer(found);
  }
  // It says Test already, and so does every description.
  const words = (item: Item) => item.description.replace(/^test — /, '');
  return <details className="wb-tasks" onToggle={event => { if (!event.currentTarget.open) clear(); }}>
    <summary>Find a Test release task</summary>
    <p>For a program or agent that works on Test. Checking a task shows its name and does nothing else.</p>
    <form role="search" onSubmit={event => { event.preventDefault(); if (!pending) void request({ query }); }}>
      <input type="search" className="wb-search" aria-label="Release task" placeholder="Approve, history…" autoComplete="off" maxLength={100} value={query}
        onChange={event => { clear(); setQuery(event.currentTarget.value); }} />
      <button className="wb-button" aria-disabled={pending}>Find tasks</button>
    </form>
    {/* The pressed button goes away with the list, so the keyboard goes on from here. */}
    <p role="status" tabIndex={-1} ref={told}>{pending ? 'Checking access…' : answer === null ? 'Tasks unavailable. Search again.' :
      !answer ? '' : !answer.results.length ? 'No matching tasks.' : selected ? 'Access checked.' :
        answer.results.length === 1 ? 'One matching task.' : answer.results.length + ' matching tasks.'}</p>
    {answer && answer.results.length > 0 && <ul className="wb-card">{answer.results.map(item => <li key={item.name}>
      <p>{words(item)}</p>
      {selected ? <code>{item.name}</code> : <button type="button" className="wb-button"
        aria-label={'Check access for ' + words(item)}
        onClick={() => { told.current?.focus(); void request({ open: item.name, version: answer.version }); }}>Check access</button>}
    </li>)}</ul>}
  </details>;
}
