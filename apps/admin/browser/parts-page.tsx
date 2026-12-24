import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import '../src/ui/admin.css';
import { Card, Caution, Dialog, Empty, Filters, Icon, More, Notice, PageHead, Row, Rows, SettingRow, Shell, Status, Waiting, Words } from '../src/index.ts';

/** For parts.check.ts only: every shared piece on one screen, with invented words. */
const square = `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 8 8"><path fill="#c9553c" d="M0 0h8v8H0z"/></svg>')}`;
function Page() {
  const [asking, setAsking] = useState(false), [busy, setBusy] = useState(false), [did, setDid] = useState(''), [state, setState] = useState('');
  const [alt, setAlt] = useState('A square'), [left, setLeft] = useState(false), [link, setLink] = useState('dune.example'), [read, setRead] = useState(true), [asks, setAsks] = useState(false);
  const say = (what: string) => () => setDid(what);
  return <Shell site={{ name: 'Ninefold Yard', address: 'On this computer' }} person={{ name: 'Jo Example', role: 'Owner' }} status={<span role="status">{did}</span>}
    sections={[{ label: 'Content', items: [{ label: 'Pages', href: '#/pages', current: true, count: 3 }, { label: 'Exhibitions', href: '#/exhibitions', count: 12 }] }]}>
    <PageHead title="Pages with a name that is long enough to need cutting short somewhere" crumb={{ label: 'Content', href: '#/' }} state={state}
      actions={<><button type="button" className="wb-button" data-quiet="" onClick={() => setState(s => s === 'Saving' ? 'Not saved' : 'Saving')}><Words of={['Save', 'Saving…']} show={state === 'Saving' ? 1 : 0} /></button><button type="button" className="wb-button" data-main="" onClick={() => setAsking(true)}><Icon name="add" />New page</button></>} />
    <Filters label="Which pages" items={[{ label: 'All', href: '#/pages', count: 3, current: true }, { label: 'Changed', href: '#/pages/changed', count: 1 }]} />
    <div className="wb-body">
      <Rows label="Changed since publishing" count={1}>
        <Row title="Visit" detail="/visit" href="#/pages/visit" picture={square} status={<Status tone="draft">Changed</Status>} end="4 min"
          actions={<More label="Visit" items={[{ label: 'Move up', onSelect: say('up') }, { label: 'Move down', onSelect: say('down'), disabled: true }, { label: 'Take off the site', onSelect: say('off'), stop: true }]} />} /></Rows>
      {read ? <Rows label="On the site" count={2}>
        <Row title="Home" detail="/" href="#/pages/home" icon="page" status={<Status tone="ok">Published</Status>} end="9 Dec" />
        <Row title="Shop" detail="/shop" href="#/pages/shop" icon="page" level={1} status={<Status tone="none">Not on the site</Status>} /></Rows>
        : <div className="wb-group"><h2>On the site</h2><Waiting label="Reading the pages…" rows={2} /></div>}
      <div style={{ padding: 24 }}>
        <Card title="Publishing" detail="Who may put changes on the site.">
          <SettingRow title="Who approves" detail="With one person, approving and publishing are one step.">{ids => <select {...ids}><option>Nobody else</option><option>Someone else</option></select>}</SettingRow>
          <SettingRow title="Approval ends when a copy changes" detail="Always on.">On</SettingRow>
        </Card>
        <Card title="Picture">
          <SettingRow title="Description" detail="For people who can’t see it." caution={left && !alt && 'Add a description for people who can’t see this picture. You can’t publish without it.'}>{ids => <input {...ids} value={alt} onChange={e => setAlt(e.currentTarget.value)} onFocus={() => { if (alt) setLeft(false); }} onBlur={() => setLeft(true)} />}</SettingRow>
          <SettingRow title="Tickets" tone="stop" caution={!link.startsWith('https://') && 'Not saved. A web address starts with https://'}>{ids => <input {...ids} value={link} onChange={e => setLink(e.currentTarget.value)} />}</SettingRow>
          <SettingRow title="Room">{ids => <><Caution id="room" tone="help" about="Room">Visitors see it under the dates.</Caution><input {...ids} aria-describedby="room" /></>}</SettingRow>
        </Card>
        <button type="button" className="wb-button" onClick={() => setRead(r => !r)}>Read again</button> <button type="button" className="wb-button" onClick={() => setAsks(true)}>Leave</button>
        <Empty title="No menus yet" action={<button type="button" className="wb-button" data-main="">New menu</button>}>A menu is a list of links that every page can show.</Empty>
      </div>
    </div>
    {asks && <Notice actions={<button type="button" className="wb-button" onClick={() => setAsks(false)}>Stay here</button>}><strong>Room isn’t saved.</strong> Leaving loses it.</Notice>}
    {asking && <Dialog title="New page" detail="You can change all of this later." busy={busy} onClose={() => setAsking(false)}>
      <form className="wb-create" onSubmit={e => { e.preventDefault(); setDid('made'); setAsking(false); }}><label>Title<input name="title" /></label><label><input type="checkbox" onChange={e => setBusy(e.currentTarget.checked)} /> Can’t be stopped now</label>
        <div className="wb-actions"><button type="button" className="wb-button" onClick={() => setAsking(false)}>Cancel</button><button className="wb-button" data-main="">Make the page</button></div></form></Dialog>}
  </Shell>;
}
createRoot(document.getElementById('root')!).render(<Page />);
