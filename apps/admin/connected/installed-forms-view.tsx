// Workbench supplies the shell and a stable host for one authority revision.
// This component is deliberately not registered by the ordinary launcher.
import { useEffect, useLayoutEffect, useState, useRef } from 'react';
import { addressOf, type Route, type Place } from '../src/plugin-navigation.ts';
import { PluginHead, WithMenu } from '../src/ui/plugin-menu.tsx';
import { Answers, Facts, NoList, Pane, Records, ShowMore, Under } from '../src/ui/plugin-parts.tsx';
import { Empty, Filters, Status, Waiting } from '../src/ui/parts.tsx';
import { installedFormsReader, installedFormsRoute, type Submission, type InstalledFormsHost } from './installed-forms-reader.ts';

import { matches, profiles, projectMenu, projectRoute, projectRows, type FormsProject, type Profile, type SummaryLine } from './forms-project.ts';

type Authority = InstalledFormsHost & { revision: string; withdrawn: AbortSignal };
type Props = { project?: FormsProject; hash: string; host: Authority; onGo(to: string, replace?: boolean): void };
type Active = { project: FormsProject | undefined; hash: string; host: Authority; revision: string; withdrawn: AbortSignal; reader: NonNullable<ReturnType<typeof installedFormsReader>> };

export function InstalledFormsView({ hash, host, onGo, project }: Props) {
  const [active, setActive] = useState<Active | null>(null);
  const { revision, withdrawn } = host;
  useLayoutEffect(() => {
    if (!revision || withdrawn.aborted) return;
    const route = projectRoute(hash, project, revision);
    const reader = installedFormsReader(route ? '#/plugins/forms?stage=test' : hash, {
      current: () => !withdrawn.aborted && host.current(),
      read: (wire, signal) => host.read(wire, signal)
    });
    if (!reader) return;
    const dispose = () => {
      reader.close();
      setActive(value => value?.reader === reader ? null : value);
    };
    withdrawn.addEventListener('abort', dispose, { once: true });
    setActive({ project, hash, host, revision, withdrawn, reader });
    return () => {
      withdrawn.removeEventListener('abort', dispose);
      reader.close();
    };
  }, [hash, host, revision, withdrawn, project]);

  // Never reuse a previous session's children while the replacement is being bound.
  const at = installedFormsRoute(hash) ?? projectRoute(hash, project, revision);
  if (!at || !active || active.project !== project || !host.current() || active.host !== host || active.hash !== hash ||
    active.revision !== revision || active.withdrawn !== withdrawn || withdrawn.aborted) return null;
  const profile = profiles(project, revision).find(p => p.page.id === at.page);
  return <WithMenu key={hash} name="Forms" at={at} who={revision} onGo={onGo} ask={async request => {
    const raw = await active.reader.ask(request);
    return project && request.action === 'menu' ? projectMenu(raw, project, revision) : raw;
  }}>
    {(route, place) => place && (project && profile
      ? <Combined at={route} place={place} source={project} profile={profile} host={host} />
      : <List at={route} place={place} reader={active.reader} onGo={onGo} />)}
  </WithMenu>;
}

type ListProps = Pick<Props, 'onGo'> & { at: Route; place: Place; reader: Active['reader'] };
function List({ at, place, reader, onGo }: ListProps) {
  const [rows, set] = useState<Submission[] | null>();
  useEffect(() => {
    let here = true;
    reader.submissions().then(result => { if (here) set(result); }, () => { if (here) set(null); });
    return () => { here = false; };
  }, [reader]);
  return <>
    <PluginHead title={place.label} />
    {rows === undefined ? <Waiting label="Reading submissions…" /> : rows === null
      ? <Empty title="Submissions unavailable" action={<a href="#/plugins/forms?stage=test">Return to Forms</a>}>
          Check your access on Test.
        </Empty>
      : <SubmissionList at={at} place={place} rows={rows} onGo={onGo} />}
  </>;
}

// Only the selected pane receives the message. Neither the table nor addresses contain answers.
export function SubmissionList({ at, place, rows, onGo }: Omit<ListProps, 'reader'> & { rows: Submission[] }) {
  const first = place.tabs[0]!.id;
  const current = place.tabs.find(t => t.id === (at.tab ?? first))!;
  const href = (open: string | null) => addressOf({ ...at, tab: current.id, open }, first);
  const lines = rows.map(({ ref, version }, i) => ({
    id: ref, href: href(ref), name: 'Submission ' + (i + 1), form: place.label, version
  }));
  const selected = rows.find(row => row.ref === at.open);
  return <SummaryTable at={at} place={place} lines={lines} column="Form" message={selected?.values.message}
    close={() => onGo(href(null), true)} />;
}

function Combined({ at, place, source, profile, host }: {
  at: Route; place: Place; source: FormsProject; profile: Profile; host: Authority;
}) {
  const [rows, set] = useState<SummaryLine[] | null>();
  useEffect(() => {
    const task = new AbortController();
    const signal = AbortSignal.any([task.signal, host.withdrawn]);
    projectRows(at, source, host, signal).then(lines => {
      if (!signal.aborted && host.current()) set(lines);
    }, () => { if (!signal.aborted) set(null); });
    return () => task.abort();
  }, [host, source, at.tab, at.page]);
  return <>
    <PluginHead title={place.label} />
    {rows === undefined ? <Waiting label="Reading submissions…" /> : rows === null
      ? <NoList why="forbidden" what={['submission', 'submissions']} />
      : <SummaryTable at={at} place={place} lines={rows} column={profile.column} profile={profile} />}
  </>;
}

export function SummaryTable({ at, place, lines, column, profile, message, close }: {
  at: Route; place: Place; lines: SummaryLine[]; column: string; profile?: Profile;
  message?: string | undefined; close?: () => void;
}) {
  const [query, search] = useState(''), [limit, show] = useState(profile?.size ?? 25);
  const input = useRef<HTMLInputElement>(null);
  const first = place.tabs[0]!.id;
  const current = place.tabs.find(t => t.id === (at.tab ?? first))!;
  const state = <Status tone={current.tone}>{current.label}</Status>;
  const found = lines.filter(line => matches(line, query));
  const visible = found.slice(0, limit).map(line => ({
    ...line, state, cells: [line.form], at: String(line.version), when: 'Record version ' + line.version
  }));
  const index = visible.findIndex(line => line.id === at.open);
  const selected = visible[index];
  return <>
    {profile?.page.blocks.map(b => b.kind === 'heading' ? <h2 key={b.kind}>{b.words}</h2>
      : b.kind === 'text' ? <p key={b.kind}>{b.words}</p> : null)}
    <div className="wb-sift"><Filters label="Which submissions" items={place.tabs.map(t => ({
      label: t.label, href: addressOf({ ...at, tab: t.id, open: null }, first), current: current.id === t.id,
      ...(t.count !== undefined && { count: t.count })
    }))} />
      <input ref={input} type="search" className="wb-search" aria-label="Search submissions" placeholder="Search"
        maxLength={100} autoComplete="off" value={query} onChange={e => {
          search(e.currentTarget.value); show(profile?.size ?? 25);
        }} />
    </div>
    <Under open={selected && message !== undefined && close && <Pane title={selected.name} state={state} actions={null}
      previous={visible[index - 1]?.href} next={visible[index + 1]?.href} onClose={close}>
      <Facts label="About this submission" of={[{ name: 'Form', value: place.label }, { name: 'Version', value: String(selected.version) }]} />
      <Answers of={[{ question: 'Message', answer: message, long: true }]} />
    </Pane>}>
      <p role="status" className="wb-vh">{found.length} found</p>
      {visible.length ? <Records label={place.label} name="Entry" columns={[{ key: 'form', label: column }]} lines={visible} time="Version" current={selected?.id} />
        : query.trim() ? <NoList why="search" what={['submission', 'submissions']} text={query}
          onClear={() => { search(''); input.current?.focus(); }} />
        : <NoList why="filter" what={['submission', 'submissions']} text={current.label} />}
      {profile && found.length > limit && <ShowMore busy={false} onMore={() => show(limit + profile.size)} />}
    </Under>
  </>;
}
