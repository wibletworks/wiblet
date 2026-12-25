import { useId, useRef, useState } from 'react';
import type { Key, Repository } from './contract.ts';
import { Copyable } from './frame.tsx';
import { HOSTS, STEPS } from './where.ts';

export interface Typed { name: string; key: string; passphrase: string }
export const NOTHING: Typed = { name: '', key: '', passphrase: '' };

/** A key that someone has already: pasted or taken from its file, and its passphrase. It is only in this form’s memory until it is sent. */
export function KeyFields({ given, onChange, about, wrong }: { given: Typed; onChange(now: Typed): void; /** The ID of what is said about it. */ about: string; wrong?: 'key' | 'passphrase' | 'name' | undefined }) {
  const [file, setFile] = useState(''), id = useId(), box = useRef<HTMLTextAreaElement>(null);
  const is = (part: keyof Typed) => ({ value: given[part], 'aria-describedby': wrong === part ? about : undefined, 'aria-invalid': wrong === part || undefined });
  const take = async (picked: File | undefined) => {
    if (!picked) return;
    // A key has a few thousand characters. Anything much longer is another file.
    if (picked.size > 65_536) return setFile(`${picked.name} is too large to be a key.`);
    onChange({ ...given, key: await picked.text() }); setFile(`From ${picked.name}`); box.current?.focus();
  };
  return <div className="wb-keyfields">
    <div><span className="wb-name"><label htmlFor={`${id}-key`}>Private key</label><label className="wb-link wb-file">Choose its file<input type="file" className="wb-vh" onChange={e => { void take(e.target.files?.[0]); e.target.value = ''; }} /></label></span>
      <textarea ref={box} id={`${id}-key`} required spellCheck={false} autoComplete="off" autoCapitalize="off" rows={5} placeholder="-----BEGIN OPENSSH PRIVATE KEY-----" {...is('key')} onChange={e => { setFile(''); onChange({ ...given, key: e.target.value }); }} />
      <small role="status">{file}</small></div>
    <div><label>Passphrase<input type="password" autoComplete="off" placeholder="If it has one" {...is('passphrase')} onChange={e => onChange({ ...given, passphrase: e.target.value })} /></label>
      <label>What to call it<input required maxLength={100} autoComplete="off" {...is('name')} onChange={e => onChange({ ...given, name: e.target.value })} /></label></div>
  </div>;
}

/** What to do with a key that was made here: its public half, and where that goes. */
export function PublicHalf({ of, repository: r }: { of: Key; repository?: Repository | undefined }) {
  const host = r?.host ?? 'other', { where, then } = STEPS[host];
  return <div className="wb-public"><Copyable text={of.public} label="Public half" />
    <ol><li>{r?.keysAt ? <>Copy the line above, then open <a href={r.keysAt} target="_blank" rel="noreferrer">{where} at {HOSTS[host]}</a>.</> : <>Copy the line above, then open {where}{host === 'other' ? '' : ` at ${HOSTS[host]}`}.</>}</li>{then.map(t => <li key={t}>{t}</li>)}</ol></div>;
}
