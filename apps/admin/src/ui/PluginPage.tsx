import { useEffect, useRef, useState } from 'react';
import { resolvePage, type Access, type Catalogue, type PluginPage } from '../plugin-pages.ts';
import { Card, Empty, Filters, PageHead, Row, Rows, SettingRow, Status, Waiting } from './parts.tsx';
import { Icon } from './icons.tsx';

type Records = Extract<PluginPage['blocks'][number], { columns: unknown }>;
export interface RecordLine { id: string; state: string; values: Record<string, string>; details?: { label: string; value: string }[] }
export interface PageProps {
  catalogue: Catalogue;
  access: Access;
  pageId: string;
  filter: string;
  group?: { label: string; selected: string; options: readonly { id: string; name: string }[] };
  // Host supplies only the current authorised projection. Keep previous lines during a refresh.
  lines: RecordLine[] | 'loading' | 'error';
  retry(): void;
  move?(request: { pageId: string; operation: string; record: string; state: string }): void;
}

const label = (s: string) => s.slice(0, 1).toUpperCase() + s.slice(1);
const badge = (line: RecordLine) => <Status tone="none">{label(line.state)}</Status>;

export function PluginScreen(props: PageProps) {
  const { catalogue, access, pageId } = props;
  const view = resolvePage(catalogue, access, pageId);
  if (!view) return <Empty title="Page unavailable">Ask the owner to check access on this stage.</Empty>;
  const key = JSON.stringify([access.person, access.site, access.stage, catalogue.reg.pin, access.approvedRevision, pageId]);
  return <Screen key={key} {...props} {...view} />;
}

function Screen({ catalogue, page, targets, nav, lines, filter, group, retry, move }: PageProps & NonNullable<ReturnType<typeof resolvePage>>) {
  const [query, search] = useState(''), [order, sort] = useState('0'), [offset, start] = useState(0);
  const [selected, select] = useState(''), [waiting, wait] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const loading = lines === 'loading';
  useEffect(() => {
    if (!loading) { wait(false); return; }
    const timer = setTimeout(() => wait(true), 500);
    return () => clearTimeout(timer);
  }, [loading]);
  useEffect(() => { start(0); }, [filter, group?.selected]);

  const { columns, kind, size } = page.blocks.at(-1) as Records;
  const all = Array.isArray(lines) ? lines : [];
  const value = (row: RecordLine, n: number) => {
    const column = columns[n];
    return column ? row.values[column.field] ?? '' : row.state;
  };
  const words = query.trim().toLowerCase();
  const found = all.filter(row => (!filter || row.state === filter)
    && columns.some((_, n) => value(row, n).toLowerCase().includes(words)));
  const by = parseInt(order), down = order.endsWith('-');
  found.sort((a, b) => value(a, by).localeCompare(value(b, by)) * (down ? -1 : 1));
  const first = Math.min(offset, Math.max(0, Math.floor((found.length - 1) / size) * size));
  const rows = found.slice(first, first + size);
  const headings = [...columns.map(c => c.label), 'State'];
  const current = all.find(row => row.id === selected);
  const address = (state: string, id = group?.selected) =>
    nav.href + (id ? '/' + (state || 'all') + '/' + encodeURIComponent(id) : state ? '/' + state : '');
  const details = current?.details ?? columns.map((c, i) => ({ label: c.label, value: current ? value(current, i) : '' }));
  const back = () => { select(''); requestAnimationFrame(() => input.current?.focus()); };
  const button = (title: string, action: () => void) => <button className="wb-button" type="button" onClick={action}>{title}</button>;
  if (current) return <>
    <PageHead title={page.title} actions={button('Back to list', back)} />
    <div className="wb-about"><p><span>Stage · {catalogue.reg.stage}</span></p></div>
    <div className="wb-body"><div className="wb-column"><h2>Details</h2>
      <dl>{details.map((d, i) => <div key={i}><dt>{d.label}</dt><dd>{d.value || 'Not set'}</dd></div>)}
        <div><dt>State</dt><dd>{badge(current)}</dd></div>
      </dl>
      {move && page.move && targets.length > 0 && <Card title="Change state"><form onSubmit={event => {
        event.preventDefault();
        const state = String(new FormData(event.currentTarget).get('state'));
        if (targets.includes(state) && page.move) move({ pageId: page.id, operation: page.move.operation, record: current.id, state });
      }}>
        <SettingRow title="Move to">{ids => <select {...ids} required className="wb-by" name="state" key={current.state}
          defaultValue={targets.includes(current.state) ? current.state : ''}>
          {!targets.includes(current.state) && <option value="">Choose a state</option>}
          {targets.map(s => <option key={s} value={s}>{label(s)}</option>)}
        </select>}</SettingRow>
        <SettingRow title="Change state"><button className="wb-button" type="submit">Move</button></SettingRow>
      </form></Card>}
    </div></div>
  </>;

  const link = (line: RecordLine) => nav.href + '/record/' + encodeURIComponent(line.id);
  const open = (event: React.MouseEvent, line: RecordLine) => {
    event.preventDefault();
    select(line.id);
    requestAnimationFrame(() => document.querySelector<HTMLElement>('.wb-bar button')?.focus());
  };
  const title = (line: RecordLine) => value(line, 0) || 'Not set';
  return <>
    <PageHead title={page.title} />
    <div className="wb-about">
      {group ? <>
        <span>Stage · {catalogue.reg.stage}</span>
        <select aria-label={group.label} className="wb-by" value={group.selected} onChange={e => {
          location.hash = address(filter, e.target.value);
        }}>
          <option value="">All forms</option>
          {group.options.map(o => <option key={o.id} value={o.id}>{o.name}</option>)}
        </select>
      </> : <p><span>Stage · {catalogue.reg.stage}</span></p>}
      {page.blocks.map(b => b.kind === 'heading' ? <h2 key={b.kind}>{b.words}</h2>
        : b.kind === 'text' ? <p key={b.kind}><span>{b.words}</span></p> : null)}
    </div>
    <div className="wb-sift">
      <Filters label="State" items={['', ...catalogue.reg.states].map(s => ({
        href: address(s), current: filter === s, label: label(s) || 'All'
      }))} />
      <span className="wb-find">
        {kind === 'table' && <select aria-label="Order" className="wb-by" value={order} onChange={e => { sort(e.target.value); start(0); }}>
          {headings.flatMap((h, i) => ['', '-'].map(d => <option key={i + d} value={i + d}>{h}, {d ? 'Z to A' : 'A to Z'}</option>))}
        </select>}
        <input ref={input} className="wb-search" type="search" aria-label={'Search ' + page.title} placeholder="Search" autoComplete="off"
          value={query} maxLength={120} onChange={e => { search(e.target.value); start(0); }} />
      </span>
    </div>
    <div className="wb-body wb-entries" aria-busy={loading}>
      <p className="wb-vh" role="status">{Array.isArray(lines) && (found.length + ' found')}</p>
      {loading ? waiting && <Waiting label="Reading the list…" rows={Math.min(size, 8)} />
        : lines === 'error' ? <Empty title="Can’t read the list" action={button('Try again', retry)}>Your search is still here.</Empty>
        : !all.length ? <Empty title={'No ' + page.title.toLowerCase() + ' yet'} action={button('Check again', retry)}>New records will appear here.</Empty>
        : !rows.length ? <Empty title={words ? 'Nothing found for “' + query + '”' : 'Nothing left in ' + label(filter)}
          action={button('Show all', () => { search(''); location.hash = address(''); input.current?.focus(); })} />
        : <>
          {all.length > size && <nav className="wb-act" aria-label="Pages">
            <button className="wb-button" aria-disabled={!first} onClick={() => start(Math.max(0, first - size))}>Previous</button>
            <button className="wb-button" aria-disabled={first + size >= found.length} onClick={() => first + size < found.length && start(first + size)}>Next</button>
          </nav>}
          {kind === 'list' ? <div onClick={e => {
            const href = (e.target as Element).closest('a')?.getAttribute('href');
            const line = rows.find(r => link(r) === href);
            if (line) open(e, line);
          }}><Rows>{rows.map((row, slot) => <Row key={slot} title={title(row)} href={link(row)}
            detail={columns[1] && value(row, 1)} status={badge(row)} />)}</Rows></div> : <table role="table" className="wb-table" aria-label={page.title}>
            <thead role="rowgroup"><tr role="row">{headings.map((h, i) => <th key={i} role="columnheader" scope="col"
              data-col={i === 0 ? 'title' : i === columns.length ? 'state' : 'field'}
              aria-sort={i === by ? down ? 'descending' : 'ascending' : undefined}>
              <button type="button" onClick={() => { sort(String(i) + (i === by && !down ? '-' : '')); start(0); }}>{h}<Icon name="down" /></button>
            </th>)}</tr></thead>
            <tbody role="rowgroup">{rows.map((row, slot) => <tr key={slot} role="row" onClick={e => open(e, row)}>
              <th role="rowheader" scope="row" data-col="title"><div><span className="wb-named"><a href={link(row)}>{title(row)}</a></span></div></th>
              {columns[1] && <td role="cell" data-col="field" data-n="0"><span className="wb-vh">{columns[1].label} </span>{value(row, 1)}</td>}
              <td role="cell" data-col="state"><span className="wb-slot">{badge(row)}</span></td>
            </tr>)}</tbody>
          </table>}
        </>}
    </div>
  </>;
}
