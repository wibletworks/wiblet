import { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { PluginScreen } from '../src/ui/PluginPage.tsx';
import { Shell } from '../src/ui/Shell.tsx';
import { Empty, PageHead, Row, Rows, Status } from '../src/ui/parts.tsx';
import { catalogue, examples, permitted, project, published, reader } from './plugin-forms.ts';

function Demo() {
  const [hash, change] = useState(location.hash);
  useEffect(() => {
    const read = () => change(location.hash);
    addEventListener('hashchange', read);
    return () => removeEventListener('hashchange', read);
  }, []);
  const [, , pageId = 'forms.overview', state = '', group = ''] = hash.split('/');
  const filter = state === 'all' ? '' : state;
  const [records, update] = useState(examples);
  const [mode, set] = useState('full');
  useEffect(() => {
    const choose = (e: Event) => set((e as CustomEvent<string>).detail);
    addEventListener('fixture', choose);
    return () => removeEventListener('fixture', choose);
  }, []);
  const extra = mode === 'many' ? records.slice(0, 4).map(r => ({ ...r, id: 'extra-' + r.id })) : [];
  const access = {
    ...reader, rows: new Set([...reader.rows, ...extra.map(r => r.id)]), enabled: mode !== 'off',
    site: mode === 'site' ? 'other' : reader.site, stage: mode === 'stage' ? 'other' : reader.stage,
    approvedRevision: mode === 'revision' ? 'old' : reader.approvedRevision!,
    grant: { ...reader.grant, pin: mode === 'pin' ? 'old' : reader.grant.pin,
      rights: mode === 'refused' ? [] : mode === 'handler' ? ['read', 'handle'] : ['read'] }
  };
  const items = [...catalogue.pages, ...catalogue.project!.pages].flatMap(p => {
    const view = permitted(access, p.id);
    return view ? [{ ...view.nav, current: p.id === pageId, icon: 'entries' as const }] : [];
  });
  const source = mode === 'empty' ? [] : mode === 'long'
    ? records.map(row => ({ ...row, message: '<script>test</script>' + 'x'.repeat(300) })) : records.concat(extra);
  const data = project(access, pageId, source, group);
  return <Shell site={{ name: 'Workshop', address: 'Synthetic example' }} sections={[{ label: 'Plugin pages', items }]}
    status="Offline preview · Invented submissions" person={{ role: mode === 'handler' ? 'Handler' : 'Reader' }}>
    {!data ? <Empty title="Page unavailable">Ask the owner to check access on this stage.</Empty>
      : data.directory ? <>
        <PageHead title={data.view.page.title} actions={<a className="wb-button" href="#/plugins/forms.enquiries">All submissions</a>} />
        <div className="wb-about"><p><span>Stage · {access.stage} · Example counts</span></p></div>
        <div className="wb-body"><Rows label="Published forms">{data.directory.map(f =>
          <Row key={f.id} href={f.href} title={f.name} detail={'ID · ' + f.id} status={<Status tone="ok">Published</Status>}
            end={f.count + (f.count === 1 ? ' submission' : ' submissions')} />)}</Rows></div>
      </> : <PluginScreen catalogue={catalogue} access={access} pageId={pageId} filter={filter}
        {...(pageId === 'forms.enquiries' && { group: { label: 'Form', selected: group, options: published } })}
        lines={mode === 'error' || mode === 'loading' ? mode : data.lines}
        retry={() => set('full')} move={request => {
          const now = project(access, pageId, records, group);
          if (request.pageId !== pageId || !now?.lines?.some(r => r.id === request.record)
            || now.view.page.move?.operation !== request.operation || !now.view.targets.includes(request.state)) return;
          update(old => old.map(r => r.id === request.record ? { ...r, state: request.state } : r));
        }} />}
  </Shell>;
}

createRoot(document.getElementById('root')!).render(<Demo />);
