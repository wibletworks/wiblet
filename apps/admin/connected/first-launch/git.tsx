import { useEffect, useId, useState } from 'react';
import type { Key } from './contract.ts';
import { Copyable, Say, Step } from './frame.tsx';
import { KeyFields, NOTHING, PublicHalf, type Typed } from './keys.tsx';
import type { Asking } from './use-source.tsx';
import { HOSTS, print, shortOf } from './where.ts';
import { onDay } from '../when.ts';

const GIT = 'Bring one in from Git';
interface Here { source: Asking; onBack(): void; onSkip?: (() => void) | undefined }

/** Where the repository is. A private one is found out about when it is asked for. */
export function Address({ source, onBack, onSkip }: Here) {
  const { state, trouble, busy } = source, id = useId(), [address, setAddress] = useState(state?.repository?.address ?? '');
  return <Step crumb={GIT} title="Where is its repository?" lead="Copy the address from the repository’s own page, at GitHub, GitLab or wherever it is." worker="runner" away={!!trouble || !!source.held} trouble={null}
    back={onBack} skip={onSkip} main={{ of: ['Look for it', 'Looking…'], works: busy }} onGo={() => void source.ask({ do: 'connect', address: address.trim() })}>
    <div className="wb-step-field"><label htmlFor={id}>Address</label>
      <input id={id} name="address" required autoComplete="off" autoCapitalize="off" spellCheck={false} inputMode="url" placeholder="git@github.com:you/your-site.git" value={address}
        aria-describedby={`${id}-more ${id}-said`} aria-invalid={!!trouble || undefined} onChange={e => { setAddress(e.target.value); source.mend(); }} />
      <p id={`${id}-more`} className="wb-small">If it is private, use the address that starts with <code>git@</code>. The key comes next.</p>
      <Say id={`${id}-said`} trouble={trouble} /></div>
  </Step>;
}

/** A server that nobody has said yes to, or one that isn’t the one they said yes to. No worker: this is about who can be trusted. */
export function ServerStep({ source, onBack, onSkip }: Here) {
  const r = source.state!.repository, { trouble, busy } = source, server = r?.server ?? 'this server', shown = r?.fingerprints ?? [];
  if (trouble?.code === 'other-server' || !shown.length) return <Step crumb={GIT} title="This isn’t the server you agreed to" lead={<>{server} showed something else than before. Nothing was sent to it, and nothing was fetched.</>} trouble={trouble?.code === 'other-server' ? undefined : trouble}
    back={onBack} skip={onSkip} main={{ of: ['Try again', 'Looking…'], works: busy }} onGo={() => void source.ask({ do: 'look' })}>
    <p>If the people who run it say that its keys are new, forget what you agreed to. You see what it shows now, and are asked again.</p>
    <p><button type="button" className="wb-button" aria-disabled={busy} onClick={() => { if (!busy) void source.ask({ do: 'forget', server }); }}>Forget this server</button></p>
  </Step>;
  return <Step crumb={GIT} title="Is this the right server?" lead={<>Wiblet hasn’t met <strong>{server}</strong> before. This is what it showed. Compare it with what the people who run that server give out.</>}
    trouble={trouble?.code === 'unknown-server' ? undefined : trouble} back={onBack} skip={onSkip} main={{ of: ['Yes, it’s the same', 'Looking…'], works: busy }} onGo={() => void source.ask({ do: 'trust', server, fingerprints: shown.map(f => f.sha256) })}>
    <dl className="wb-prints">{shown.map(f => <div key={f.sha256}><dt>{f.kind}</dt><dd><code>{print(f.sha256)}</code></dd></div>)}</dl>
    <p className="wb-small">If yours is different, or you can’t find out, go back. Someone may be pretending to be this server. You’re asked only once.</p>
  </Step>;
}

const ADD = 'Add it and try', MAKE = 'Make a key', TRY = 'Try it', TRYING = 'Trying…', CHECKING = 'Checking…', MAKING = 'Making…', WORDS = [ADD, MAKE, TRY, TRYING, CHECKING, MAKING];
const WRONG: { [code: string]: 'key' | 'passphrase' | 'name' } = { 'bad-key': 'key', 'key-kind': 'key', 'bad-passphrase': 'passphrase', name: 'name' };
/** A private repository: a key that they have, one that is made for it here, or one that is here already. No worker beside any of it. */
export function KeyStep({ source, onBack, onSkip }: Here) {
  const s = source.state!, r = s.repository!, { trouble, busy, asked } = source, used = s.keys.find(k => k.id === r.key), id = useId();
  // One that is made while this is open has its own place, so it doesn’t also turn up among those that were here.
  const [were] = useState(() => new Set(s.keys.filter(k => k.server === r.server && !(k.id === r.key && k.made)).map(k => k.id))), here = s.keys.filter(k => were.has(k.id));
  const made = used?.made && !were.has(used.id) ? used : undefined, [another, setAnother] = useState(false), added = used && !used.made && !were.has(used.id) && !another ? used : undefined;
  const [way, setWay] = useState<'use' | 'add' | 'make'>(made ? 'make' : here.length ? 'use' : 'add');
  const [typed, setTyped] = useState<Typed>({ ...NOTHING, name: `My key for ${r.server}` }), [name, setName] = useState(shortOf(r.address)), [picked, setPicked] = useState(used && were.has(used.id) ? used.id : here[0]?.id ?? '');
  // A key that was taken isn’t kept here.
  useEffect(() => { if (used && !used.made) { setTyped(was => ({ ...was, key: '', passphrase: '' })); setAnother(false); } }, [used?.id]);
  const about = `${id}-said`, chosen = here.find(k => k.id === picked);
  const choose = (to: typeof way) => { setWay(to); source.mend(); };
  // One button for the three ways, so it keeps the width of the longest.
  const does = way === 'add' && !added ? [ADD, asked === 'password' ? CHECKING : TRYING] : way === 'make' && !made ? [MAKE, MAKING] : [TRY, TRYING];
  const main = { of: WORDS, show: WORDS.indexOf(does[busy ? 1 : 0]!), works: busy, off: way === 'use' && !chosen };
  const { address } = r, go = () => void source.ask(way === 'add' && added ? { do: 'use-key', address, id: added.id } : way === 'add' ? { do: 'add-key', address, ...typed, name: typed.name.trim() } : way === 'use' ? { do: 'use-key', address, id: picked } : made ? { do: 'use-key', address, id: made.id } : { do: 'make-key', address, name: name.trim() });
  const card = (value: typeof way, title: string, says: string) => <label className="wb-key-way"><input type="radio" name={`${id}-way`} value={value} checked={way === value} onChange={() => choose(value)} /><span><b>{title}</b><small>{says}</small></span></label>;
  return <Step crumb={GIT} title="It needs a key" lead={<><strong>{shortOf(r.address)}</strong> is private, or isn’t there. With a key, {HOSTS[r.host]} lets Wiblet read it.</>} trouble={trouble?.code === 'needs-key' ? undefined : trouble} said={about} back={onBack} skip={onSkip} main={main} onGo={go}>
    <div className="wb-key-ways" role="radiogroup" aria-label="Which key">
      {here.length > 0 && card('use', 'Use one that is here', 'A key that was made or added before, for the same server.')}
      {card('add', 'Add a key you have', 'Wiblet can then reach whatever that key reaches, not only this.')}
      {card('make', 'Make a new key', 'For this one repository, and only to read it. The safer choice.')}
    </div>
    <p className="wb-vh" role="status">{made && 'The key is made. Copy its public half, and follow the steps beside it.'}</p>
    <div className="wb-panel">
      {way === 'use' ? <><ul className="wb-choose">{here.map(k => <li key={k.id}><label><input type="radio" name={`${id}-key`} checked={picked === k.id} onChange={() => { setPicked(k.id); source.mend(); }} /><span><b>{k.name}</b><small>{keySays(k)}</small></span></label></li>)}</ul>
        {r.host === 'github' && chosen?.made && <p className="wb-small">GitHub takes a deploy key for one repository only. For another, make a new one.</p>}</>
        : way === 'add' && added ? <div className="wb-public"><p><strong>{added.name}</strong> is here now. If {HOSTS[r.host]} doesn’t take it, look whether its public half is in your account there, or among this repository’s deploy keys.</p><Copyable text={added.public} label="Public half" /><p><button type="button" className="wb-link" onClick={() => { setAnother(true); source.mend(); }}>Add another key instead</button></p></div>
        : way === 'add' ? <KeyFields given={typed} about={about} wrong={trouble && WRONG[trouble.code]} onChange={now => { setTyped(now); if (trouble) source.mend(); }} />
          : made ? <PublicHalf of={made} repository={r} />
            : <div className="wb-step-field"><label htmlFor={`${id}-name`}>What to call it</label><input id={`${id}-name`} required maxLength={100} autoComplete="off" value={name} aria-invalid={trouble?.code === 'name' || undefined} aria-describedby={trouble?.code === 'name' ? about : undefined} onChange={e => { setName(e.target.value); if (trouble) source.mend(); }} />
              <p className="wb-small">Wiblet keeps the private half and never shows it. You get the public half, to give to {HOSTS[r.host]}.</p></div>}
    </div>
  </Step>;
}
export const keySays = (k: Key) => `${k.made ? 'Made' : 'Added'} ${onDay(k.added)}. ${k.lastUsed ? `Last used ${onDay(k.lastUsed)}.` : 'Not used yet.'}`;

/** Only where there is a choice: several branches, or several sites in one repository. */
export function Part({ source, onBack, onSkip }: Here) {
  const r = source.state!.repository!, { trouble, busy } = source, id = useId(), branches = r.branches ?? [], folders = r.folders ?? [];
  const [branch, setBranch] = useState(r.branch ?? branches[0] ?? ''), [picked, setFolder] = useState(r.folder ?? ''), folder = folders.includes(picked) ? picked : folders[0] ?? '', several = folders.length > 1, other = branch !== r.branch;
  return <Step crumb={GIT} title={several ? 'Which site is it?' : 'Which branch is it on?'} lead={several ? <><strong>{shortOf(r.address)}</strong> has more than one folder with a wiblet.json. The one that you choose is checked next.</> : <><strong>{shortOf(r.address)}</strong> has more than one branch. The first is the one it names as its own.</>}
    worker="runner" trouble={trouble} back={onBack} skip={onSkip} main={{ of: ['Get it', 'Getting…'], works: busy }} onGo={() => void source.ask({ do: 'fetch', address: r.address, branch, ...(several && !other ? { folder } : {}) })}>
    <div className="wb-step-field"><label htmlFor={`${id}-branch`}>Branch</label><select id={`${id}-branch`} value={branch} onChange={e => { setBranch(e.target.value); source.mend(); }}>{branches.map(b => <option key={b}>{b}</option>)}</select></div>
    {several && <div className="wb-step-field"><label htmlFor={`${id}-folder`}>Folder</label><select id={`${id}-folder`} value={other ? '?' : folder} disabled={other} onChange={e => { setFolder(e.target.value); source.mend(); }}>{other ? <option value="?">You choose it once that branch is read</option> : folders.map(f => <option key={f} value={f}>{f || 'The top of the repository'}</option>)}</select>{folders.length >= 100 && <p className="wb-small">These are the first 100. To name another, run <code>wiblet connect</code> with the address, the branch and the folder.</p>}</div>}
  </Step>;
}

/** A repository without a site in it. What it looks like instead, and the three things that can be meant. */
export function NotASite({ source, onBack, onSkip }: Here) {
  const r = source.state!.repository!, { trouble, busy } = source, id = useId(), branches = r.branches ?? [], [branch, setBranch] = useState(r.branch ?? branches[0] ?? '');
  // What was found stays while it looks again.
  const [found] = useState(trouble), says = trouble ?? found;
  return <Step crumb={GIT} title={says?.says.replace(/\.$/, '') ?? 'This isn’t a Wiblet site'} lead={<><strong>{shortOf(r.address)}</strong>{r.branch && <>, on the branch {r.branch}</>}. {says?.fix}</>} trouble={null}
    back={onBack} skip={onSkip} main={{ of: ['Look again', 'Looking…'], works: busy }} onGo={() => void source.ask(branch ? { do: 'fetch', address: r.address, branch } : { do: 'look' })}>
    <dl className="wb-meant">
      <div><dt>Is your site in it?</dt><dd>Commit its folder, with the wiblet.json in it, and look again.{branches.length > 1 && <> Or it is on another branch: <select aria-label="Branch" value={branch} onChange={e => setBranch(e.target.value)}>{branches.map(b => <option key={b}>{b}</option>)}</select></>}</dd></div>
      <div><dt>Is it another repository?</dt><dd>Go back and give its address. A key that you added stays.</dd></div>
      <div><dt>Moving from something else?</dt><dd>Start a new site. Its pages are written for Wiblet. You add your words and pictures here.</dd></div>
    </dl>
  </Step>;
}
