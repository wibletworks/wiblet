import { useState, useSyncExternalStore } from 'react';
import { createRoot } from 'react-dom/client';
import '../src/ui/admin.css';
import '../connected/connected.css';
import { Card, Empty, Filters, PageHead, Row, Rows, SettingRow, Shell, Status, Waiting, Words } from '../src/index.ts';

// Standalone host preview. No provider code, credential input, browser storage or API.
const stages = { dev: 'Dev', test: 'Test', production: 'Production' };
type Stage = keyof typeof stages;
const senders = ['hello@example.invalid', 'office@example.invalid'];
const fixture = new URLSearchParams(location.search).get('fixture');
const owner = fixture !== 'denied';
const counts = Array.from({ length: 31 }, (_, n) => 'Activity (' + n + ')');
const watch = (notify: () => void) => {
  addEventListener('hashchange', notify);
  return () => removeEventListener('hashchange', notify);
};
function initial() {
  return { selected: false, sender: senders[0]!, tests: [] as string[] };
}
function Preview() {
  const [, area, key] = useSyncExternalStore(watch, () => location.hash).split('/');
  const stage: Stage = key === 'production' || key === 'dev' ? key : 'test';
  const activity = area === 'activity';
  const [settings, set] = useState({ dev: initial(), test: initial(), production: initial() });
  const [failed, fail] = useState(fixture === 'failed');
  const current = settings[stage];
  const available = stage === 'test' && fixture !== 'empty';
  const ready = owner && available && current.selected;
  const update = (change: Partial<ReturnType<typeof initial>>) => {
    if (owner && available) set(all => ({ ...all, [stage]: { ...all[stage], ...change } }));
  };
  const total = current.tests.length;
  const capture = () => {
    if (ready && total < 30) update({ tests: [current.sender, ...current.tests] });
  };
  const page = activity ? 'activity' : 'resend';
  const status = stage === 'production' ? 'Off' : !available ? 'Unavailable' : ready ? 'Local only' : 'Off';
  const show = owner && !failed && fixture !== 'loading';
  return <Shell site={{ name: 'Alder Street Rooms', address: 'Offline preview' }}
    person={{ name: 'Jo Example', role: owner ? 'Owner' : 'Editor' }}
    sections={owner ? [{ label: 'Email settings', items: [
      { label: 'Resend', href: '#/resend/' + stage, icon: 'settings', current: !activity },
      { label: 'Activity', href: '#/activity/' + stage, icon: 'history', current: activity },
    ] }] : []}
    status={<span role="status">Offline preview · No email leaves this device</span>}>
    <PageHead title={activity ? 'Activity' : 'Resend'} state={show ? status : 'Preview'}
      actions={show && !activity && <>
        <a href={'#/activity/' + stage} className="wb-button" aria-live="polite"><Words of={counts} show={total} /></a>
        <button className="wb-button" data-main="" disabled={!ready || total >= 30} onClick={capture}>Capture test</button></>} />
    {owner && <Filters label="Stage" items={Object.entries(stages).map(([id, label]) =>
      ({ label, current: stage === id, href: '#/' + page + '/' + id }))} />}
    <div className="wb-body" key={stage + page}>
      {!owner ? <Empty title="Access denied">Only the site owner can manage email settings and review activity.</Empty>
        : failed ? <Empty title="Couldn’t read the settings" action={<button className="wb-button" onClick={() => fail(false)}>Try again</button>}>No changes were made.</Empty>
        : fixture === 'loading' ? <Waiting label="Reading settings…" rows={6} />
        : activity ? <>
          <Rows label="Local tests" count={total}>
            {current.tests.map((sender, i) => <Row key={total - i} title={'[test] New enquiry · ' + (total - i)} detail={sender}
              status={<Status tone="ok">Captured locally</Status>} />)}
          </Rows>
          {!total && <Empty title="No tests yet">{available ? 'Choose Resend and capture a test in this stage.' : 'Local tests are available in Test.'}</Empty>}
          {stage === 'test' && fixture !== 'empty' && <Rows label="Example outcomes">
            <Row title="Enquiry 104" detail="Check provider records before trying again." status={<Status tone="stop">Unknown</Status>} />
            <Row title="Enquiry 103" detail="Approval changed. This notice stays on hold." status={<Status tone="draft">Held</Status>} />
            <Row title="Enquiry 102" detail="No permission to notify this office." status={<Status tone="none">Denied</Status>} />
            <Row title="Enquiry 101" detail="No provider was ready. No retry." status={<Status tone="none">Unavailable</Status>} />
          </Rows>}
        </> : <div className="wb-column">
          <Card title="Transactional email" detail={'Offline preview for ' + stages[stage] + '. No email will be sent.'}>
            <SettingRow title="Resend" detail="Registration makes the provider available to choose.">
              <Status tone={stage === 'production' ? 'none' : 'ok'}>{stage === 'production' ? 'Installed · Off' : 'Registered'}</Status>
            </SettingRow>
            <SettingRow title="Email provider" detail="Applies only to new notices in this stage.">
              {ids => <select {...ids} disabled={!available} value={ready ? 'resend' : 'off'}
                onChange={e => update({ selected: e.currentTarget.value === 'resend' })}>
                <option value="off">None</option><option value="resend">Resend</option>
              </select>}
            </SettingRow>
            <SettingRow title="Connection" detail="External sending is disabled.">
              <Status tone="none">Offline</Status>
            </SettingRow>
          </Card>
          <Card title="Sender">
            <SettingRow title="From address" detail="Changing the sender clears the provider choice.">
              {ids => <select {...ids} disabled={!available} value={available ? current.sender : ''}
                onChange={e => update({ sender: e.currentTarget.value, selected: false })}>
                {!available && <option value="">Not set</option>}
                {senders.map(address => <option key={address}>{address}</option>)}
              </select>}
            </SettingRow>
            <SettingRow title="Sending domain" detail="Domain verification is simulated.">{available ? 'example.invalid' : 'Not set'}</SettingRow>
            <SettingRow title="Sending key" detail="Only the presence of a stage key is shown.">
              {available ? '•••••••• · Simulated' : 'Not set'}
            </SettingRow>
          </Card>
          <Card title="Local capture" detail={available ? 'Choose Resend to capture up to 30 tests. Reload to clear them.'
            : stage === 'production' ? 'Production stays off in this preview.' : 'No sender or key is set. Switch to Test to try a capture.'}>
            <SettingRow title="New enquiry" detail="A new enquiry is ready to read in Wiblet.">
              <Status tone="none">Example</Status>
            </SettingRow>
          </Card>
        </div>}
    </div>
  </Shell>;
}
createRoot(document.getElementById('root')!).render(<Preview />);
