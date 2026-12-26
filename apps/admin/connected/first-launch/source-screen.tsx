import { useEffect, useId, useRef, useState } from 'react';
import { Card, Dialog, Empty, More, Notice, Notices, PageHead, Said, SettingRow, Status, Waiting, Words } from '../../src/index.ts';
import { onDay, when } from '../when.ts';
import type { Key, SourceLink } from './contract.ts';
import { Copyable } from './frame.tsx';
import type { Line } from '../release-connection.ts';
import { KeyFields, NOTHING, PublicHalf, type Typed } from './keys.tsx';
import { OnItsWay } from './on-its-way.tsx';
import { PasswordAgain, useSource, type Asking } from './use-source.tsx';
import { HOSTS, howMany, leftSays, placeIn, print, shortOf } from './where.ts';

/**
 * Settings, Source: where this site comes from, what has changed there since, and the keys and servers that it uses.
 * Looking changes nothing. What is brought in goes into the drafts, never onto the site that visitors see.
 */
export function SourceScreen({ link, tool = 'wiblet', line }: { link: SourceLink; /** How a command starts here. */ tool?: string; /** What publishing is asked through. Left out, nothing is said of it. */ line?: Line }) {
  const source = useSource(link), { state: s, busy, trouble, asked } = source, [done, setDone] = useState(''), [open, setOpen] = useState<{ what: 'add' | 'make' } | { what: 'show' | 'remove'; key: Key } | null>(null);
  const r = s?.repository, f = s?.found, git = s?.way === 'git' && !!r, can = git || s?.way === 'folder' || s?.way === 'new', [looked, setLooked] = useState(false), [came, setCame] = useState(0);
  useEffect(() => { document.getElementById('wb-main')?.focus(); }, []);
  const look = async () => { setDone(''); setLooked(false); if (await source.ask({ do: 'look' })) setLooked(true); };
  const bring = () => { setDone(''); void source.ask({ do: 'bring-in', mark: f!.mark }); };
  /** A server that nobody here has agreed to, as after it was forgotten. */
  const prints = f || s?.faults ? undefined : r?.fingerprints?.length ? r.fingerprints : undefined;
  const agree = async () => { setDone(''); const now = await source.ask({ do: 'trust', server: r!.server, fingerprints: prints!.map(p => p.sha256) }); if (now && !now.trouble) await look(); };
  const shut = () => { setOpen(null); source.mend(); }, looking = busy && (asked === 'look' || s?.busy === 'fetching' || s?.busy === 'checking' || s?.busy === 'reading'), bringing = busy && (asked === 'bring-in' || s?.busy === 'bringing-in'), was = useRef(false);
  // It can take longer than the answer, and ask for the password in between.
  useEffect(() => { if (bringing) { was.current = true; return; } if (!was.current || busy || source.held) return; was.current = false; setCame(n => n + 1); /* Also without an answer: they may be in. */ if (!trouble && !f?.plan && !s?.faults) { setLooked(false); setDone(`The changes are in. Visitors don’t see them yet.${line ? ' The next step is below, under “On its way to visitors”.' : ''}`); } }, [bringing, busy, source.held, trouble, f, s]);
  return <>
    <PageHead title="Source" actions={can && <button type="button" className="wb-button" data-main={f?.plan || prints ? undefined : ''} aria-disabled={busy} onClick={() => { if (!busy) void look(); }}><Words of={['Look for changes', 'Looking…']} show={looking ? 1 : 0} /></button>} />
    <div className="wb-body"><div className="wb-column">
      {!s ? source.lost ? <Empty title="Can’t read where this site comes from" action={<button type="button" className="wb-button" onClick={() => void source.read()}>Try again</button>}>The server didn’t answer. Nothing was changed.</Empty> : <Waiting label="Reading where this site comes from…" />
        : <>
          <Card title="Where this site comes from">
            {git ? <><SettingRow title="Repository" detail={<code>{r.address}</code>}>{HOSTS[r.host] === HOSTS.other ? r.server : HOSTS[r.host]}</SettingRow>
              <SettingRow title="Branch">{r.branch ?? 'Not chosen'}</SettingRow>{!!r.folder && <SettingRow title="Folder in it"><code>{r.folder}</code></SettingRow>}</>
              : <SettingRow title={s.way === 'example' ? 'The example' : 'A folder on this computer'} detail={s.folder ? <code>{s.folder.path}</code> : s.way === 'example' ? 'It is part of Wiblet, so there is nothing to look for.' : 'Wiblet doesn’t know which one. The site came in before Wiblet kept that, or from a folder outside projects/.'} />}
            {!can && s.way !== 'example' && <SettingRow title="To look for changes here" detail={<>Use a terminal in Wiblet’s folder. If the site’s folder is directly in <code>projects/</code>, run <code>{tool} update projects/&lt;its folder&gt;</code> once, and the line it ends with if it shows one. If it is in a repository, run <code>{tool} connect</code> and its address.</>} />}
            {s.before !== undefined && <SettingRow title="Nothing came in from there yet" detail={<>Before, this site came from {s.before ? <code>{s.before}</code> : 'somewhere else'}.</>}><button type="button" className="wb-button" aria-disabled={busy} onClick={() => { if (!busy) void source.ask({ do: 'back' }); }}>Go back to that</button></SettingRow>}
          </Card>
          {can && <Card title="Changes there" detail="Looking changes nothing. What you bring in goes into the drafts, and visitors see it once you publish.">
            <div className="wb-changes" role="group" aria-label="What changed there" tabIndex={0}>
              <p role="status">{s.faults?.length ? <Status tone="stop">{howMany(s.faults.length, 'thing')} to put right there first</Status> : f?.plan ? <><Status tone="draft">Something changed</Status>{f.commit && <> in <code>{f.commit.id.slice(0, 7)}</code>, {when(f.commit.at)}</>}</> : prints ? <>Wiblet hasn’t met <strong>{r!.server}</strong> before. Compare this with what the people who run it give out.</> : looked && f ? <Status tone="ok">Nothing has changed there since</Status> : 'Look for changes to see what is new.'}</p>
              {prints && <dl className="wb-prints">{prints.map(p => <div key={p.sha256}><dt>{p.kind}</dt><dd><code>{print(p.sha256)}</code></dd></div>)}</dl>}
              {s.faults?.length ? <ul>{s.faults.map((x, n) => <li key={n}><strong>{x.says}</strong> {x.fix} <code>{placeIn(x)}</code></li>)}</ul>
                : f?.plan && <><pre><code>{f.plan}</code></pre>{f.left.length > 0 && <p className="wb-small">Left out: {f.left.map(l => `${l.name} (${leftSays(l)})`).join(', ')}.</p>}</>}
            </div>
            <div className="wb-changes-foot"><Said>{!open && trouble && trouble.code !== 'unknown-server' && <><strong>{trouble.says}</strong>{trouble.fix && ` ${trouble.fix}`}</>}</Said>
              <button type="button" className="wb-button" data-main={f?.plan || prints ? '' : undefined} aria-disabled={busy || !f?.plan && !prints} onClick={() => { if (busy) return; if (prints) void agree(); else if (f?.plan) bring(); }}><Words of={['Bring them in', 'Bringing them in…', 'Yes, it’s the same']} show={prints ? 2 : bringing ? 1 : 0} /></button></div>
          </Card>}
          {line && s.way !== 'example' && <OnItsWay line={line} when={String(came)} />}
          {(git || s.keys.length > 0) && <Card title="Keys" detail="What Wiblet opens a private repository with. The private halves are sealed, and nobody can see them.">
            {s.keys.map(k => <SettingRow key={k.id} title={k.name} caution={k.lost && 'Its secret is gone, as after a backup was put back, so it opens nothing. Add it again.'} tone="stop"
              detail={<>For {k.server}. {k.made ? 'Made' : 'Added'} {onDay(k.added)}. {k.lastUsed ? `Last used ${onDay(k.lastUsed)}.` : 'Not used yet.'}<br /><code>{print(k.fingerprint)}</code></>}>
              <span className="wb-acts"><span className="wb-slot">{k.used && <Status tone="ok">In use</Status>}</span><More label={k.name} about={k.used ? 'The site comes in with this one. Use another before you remove it.' : undefined} items={[{ label: 'Show its public half', onSelect: () => setOpen({ what: 'show', key: k }) },
                { label: 'Try it, and use it', disabled: k.used || k.lost === true || k.server !== r?.server, onSelect: () => { setDone(''); void source.ask({ do: 'use-key', address: r!.address, id: k.id }).then(now => { if (now && !now.trouble) setDone(`${k.name} opened it, and is used from now on.`); }); } }, { label: 'Remove', stop: true, disabled: k.used, onSelect: () => { source.mend(); setOpen({ what: 'remove', key: k }); } }]} /></span></SettingRow>)}
            {!s.keys.length && <p className="wb-after">None yet. A public repository needs none.</p>}
            {git && r.ssh && <div className="wb-changes-foot"><button type="button" className="wb-button" onClick={() => { source.mend(); setOpen({ what: 'add' }); }}>Add a key you have</button><button type="button" className="wb-button" onClick={() => { source.mend(); setOpen({ what: 'make' }); }}>Make a new key</button></div>}
          </Card>}
          {s.servers.length > 0 && <Card title="Servers you agreed to" detail="Wiblet refuses one of these if it shows another key. Forget it if its people say that they changed it, and you’re asked again.">
            {s.servers.map(x => <SettingRow key={x.server} title={x.server} detail={<>{x.by} agreed on {onDay(x.since)}.{x.fingerprints.map(p => <span key={p.sha256}><br /><code>{print(p.sha256)}</code></span>)}</>}><button type="button" className="wb-button" aria-label={`Forget ${x.server}`} aria-disabled={busy} onClick={() => { if (!busy) void source.ask({ do: 'forget', server: x.server }).then(now => { if (now && !now.trouble) setDone(`${x.server} is forgotten. You’re asked about it the next time.`); }); }}>Forget</button></SettingRow>)}
          </Card>}
        </>}
    </div></div>
    <Notices done={done} onClose={() => setDone('')}>{s && source.lost && <Notice actions={<button type="button" className="wb-button" onClick={() => void source.read()}>Try again</button>}><strong>The server didn’t answer.</strong> What you see may be out of date.</Notice>}</Notices>
    {s && open?.what === 'add' && <Add source={source} onClose={shut} onDone={(name, used) => { setOpen(null); setDone(used ? `${name} was added, and is used from now on.` : `${name} was added, but didn’t open the repository. The one before it is still used.`); }} />}
    {s && open?.what === 'make' && <Make source={source} onClose={shut} />}
    {open?.what === 'show' && <Dialog title={open.key.name} detail="Its public half. It is no secret." onClose={shut}><div className="wb-create"><PublicHalf of={open.key} repository={open.key.server === r?.server ? r : undefined} /></div><div className="wb-actions"><button type="button" className="wb-button" onClick={shut}>Close</button></div></Dialog>}
    {open?.what === 'remove' && <Remove source={source} of={open.key} onClose={shut} onDone={() => { setOpen(null); setDone(`${open.key.name} was removed.`); }} />}
    <PasswordAgain source={source} />
  </>;
}

interface Form { source: Asking; onClose(): void }
const says = ({ trouble }: Asking) => trouble && <><strong>{trouble.says}</strong>{trouble.fix && ` ${trouble.fix}`}</>;
function Add({ source, onClose, onDone }: Form & { onDone(name: string, used: boolean): void }) {
  const { server, address } = source.state!.repository!, had = useState(() => source.state!.keys.length)[0], [typed, setTyped] = useState<Typed>({ ...NOTHING, name: `My key for ${server}` }), id = useId(), { busy, trouble } = source, now = source.state!.keys.length;
  // Also when it went on by itself after the password.
  useEffect(() => { if (now > had && !busy) onDone(typed.name.trim(), !trouble); }, [now, busy, trouble]);
  return <Dialog title="Add a key you have" detail={`For ${server}. Wiblet can then reach whatever that key reaches. It is tried at once.`} busy={busy} onClose={onClose}>
    <form className="wb-create wb-stacked" method="post" onSubmit={e => { e.preventDefault(); if (!busy) void source.ask({ do: 'add-key', address, ...typed, name: typed.name.trim() }); }}>
      <KeyFields given={typed} about={id} wrong={trouble?.code === 'bad-passphrase' ? 'passphrase' : trouble?.code === 'name' ? 'name' : trouble?.code === 'bad-key' || trouble?.code === 'key-kind' ? 'key' : undefined} onChange={v => { setTyped(v); if (trouble) source.mend(); }} />
      <Said id={id}>{says(source)}</Said><Foot {...{ busy, onClose }} of={['Add it and try', 'Trying…']} /></form></Dialog>;
}
/** First the name, then what to do with it. The window stays the same one. */
function Make({ source, onClose }: Form) {
  const { state, busy, trouble } = source, r = state!.repository!, [were] = useState(() => new Set(state!.keys.map(k => k.id))), made = state!.keys.find(k => k.made && !were.has(k.id)), [name, setName] = useState(shortOf(r.address)), id = useId();
  return <Dialog title="Make a new key" detail="For this one repository, and only to read it. The safer choice." busy={busy} onClose={onClose}>
    <form className="wb-create" method="post" onSubmit={e => { e.preventDefault(); if (busy) return; if (!made) return void source.ask({ do: 'make-key', address: r.address, name: name.trim() }); void source.ask({ do: 'use-key', address: r.address, id: made.id }).then(now => { if (now && !now.trouble) onClose(); }); }}>
      <p className="wb-vh" role="status">{made && 'The key is made. Copy its public half, and follow the steps.'}</p>
      {made ? <PublicHalf of={made} repository={r} /> : <label>What to call it<input required maxLength={100} autoComplete="off" value={name} aria-describedby={trouble ? id : undefined} aria-invalid={trouble?.code === 'name' || undefined} onChange={e => { setName(e.target.value); if (trouble) source.mend(); }} /></label>}
      <Said id={id}>{says(source)}</Said><Foot {...{ busy, onClose }} of={made ? ['Try it, and use it', 'Trying…'] : ['Make a key', 'Making…']} /></form></Dialog>;
}
function Remove({ source, of: k, onClose, onDone }: Form & { of: Key; onDone(): void }) {
  const { busy } = source;
  return <Dialog title={`Remove ${k.name}?`} detail={`Wiblet deletes its half for good, and no backup brings that back. ${k.server} still knows the public half, so take it off there too.`} busy={busy} onClose={onClose}>
    <form method="post" onSubmit={e => { e.preventDefault(); if (!busy) void source.ask({ do: 'remove-key', id: k.id }).then(now => { if (now && !now.trouble) onDone(); }); }}><Said>{says(source)}</Said><Foot {...{ busy, onClose }} of={['Remove the key', 'Removing…']} /></form></Dialog>;
}
const Foot = ({ busy, onClose, of }: { busy: boolean; onClose(): void; of: string[] }) => <div className="wb-actions"><button type="button" className="wb-button" aria-disabled={busy} onClick={() => { if (!busy) onClose(); }}>Cancel</button><button className="wb-button" data-main="" aria-disabled={busy}><Words of={of} show={busy ? 1 : 0} /></button></div>;
