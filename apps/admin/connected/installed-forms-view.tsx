// Workbench supplies the shell and a stable host for one authority revision.
// This component is deliberately not registered by the ordinary launcher.
import { useEffect, useLayoutEffect, useState } from 'react';
import { addressOf, type Route, type Place } from '../src/plugin-navigation.ts';
import { PluginHead, WithMenu } from '../src/ui/plugin-menu.tsx';
import { Answers, Facts, NoList, Pane, Records, Under } from '../src/ui/plugin-parts.tsx';
import { Empty, Filters, Status, Waiting } from '../src/ui/parts.tsx';
import { installedFormsReader, installedFormsRoute, type Submission, type InstalledFormsHost } from './installed-forms-reader.ts';

type Authority = InstalledFormsHost & { revision: string; withdrawn: AbortSignal };
type Props = { hash: string; host: Authority; onGo(to: string, replace?: boolean): void };
type Active = { hash: string; host: Authority; revision: string; withdrawn: AbortSignal; reader: NonNullable<ReturnType<typeof installedFormsReader>> };

export function InstalledFormsView({ hash, host, onGo }: Props) {
  const [active, setActive] = useState<Active | null>(null);
  const { revision, withdrawn } = host;
  useLayoutEffect(() => {
    if (!revision || withdrawn.aborted) return;
    const reader = installedFormsReader(hash, {
      current: () => !withdrawn.aborted && host.current(),
      read: (wire, signal) => host.read(wire, signal)
    });
    if (!reader) return;
    const dispose = () => {
      reader.close();
      setActive(value => value?.reader === reader ? null : value);
    };
    withdrawn.addEventListener('abort', dispose, { once: true });
    setActive({ hash, host, revision, withdrawn, reader });
    return () => {
      withdrawn.removeEventListener('abort', dispose);
      reader.close();
    };
  }, [hash, host, revision, withdrawn]);

  // Never reuse a previous session's children while the replacement is being bound.
  const at = installedFormsRoute(hash);
  if (!at || !active || active.host !== host || active.hash !== hash ||
    active.revision !== revision || active.withdrawn !== withdrawn || withdrawn.aborted) return null;
  return <WithMenu key={hash} name="Forms" at={at} who={revision} ask={active.reader.ask} onGo={onGo}>
    {(route, place) => place && <List at={route} place={place} reader={active.reader} onGo={onGo} />}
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
  const state = <Status tone={current.tone}>{current.label}</Status>;
  const lines = rows.map(({ ref, version }, i) => ({
    id: ref, href: href(ref), name: 'Submission ' + (i + 1), state, cells: [place.label],
    at: String(version), when: 'Record version ' + version
  }));
  const index = rows.findIndex(row => row.ref === at.open);
  const selected = rows[index];
  return <>
    <div className="wb-sift"><Filters label="Which submissions" items={place.tabs.map(t => ({
      label: t.label, href: addressOf({ ...at, tab: t.id, open: null }, first), current: current.id === t.id,
      ...(t.count !== undefined && { count: t.count })
    }))} /></div>
    <Under open={selected?.values.message !== undefined && <Pane title={lines[index]!.name} state={state} actions={null}
      previous={lines[index - 1]?.href} next={lines[index + 1]?.href} onClose={() => onGo(href(null), true)}>
      <Facts label="About this submission" of={[{ name: 'Form', value: place.label }, { name: 'Version', value: String(selected.version) }]} />
      <Answers of={[{ question: 'Message', answer: selected.values.message, long: true }]} />
    </Pane>}>
      {lines.length ? <Records label={place.label} name="Entry" columns={[{ key: 'form', label: 'Form' }]} lines={lines} time="Version" current={selected?.ref} />
        : <NoList why="filter" what={['submission', 'submissions']} text={current.label} />}
    </Under>
  </>;
}
