import { useEffect, useRef, useState } from 'react';
import { HOME } from '../home.tsx';
import type { Person } from '../connection.ts';
import type { SourceLink, State } from './contract.ts';
import { Desk, Step } from './frame.tsx';
import { Address, KeyStep, NotASite, Part, ServerStep } from './git.tsx';
import { Check, Choose, Folder, Getting, Here, New, Where } from './screens.tsx';
import { PasswordAgain, useSource } from './use-source.tsx';
import { formIn, onlyOne, placeOf, START, type Place } from './where.ts';

/**
 * What an owner has in place of the admin until there is a site. Which step it is comes from the server’s state alone, and
 * a form that nothing was sent from yet from the address. ../../../../docs/architecture/22a-first-launch.md says what each step is for.
 */
export function FirstLaunch({ link, person, onOpen, onSignOut }: { link: SourceLink; person: Person; /** There is a site, so they go to the admin. */ onOpen(): void; onSignOut?(): void }) {
  const source = useSource(link), { state, busy } = source, [hash, setHash] = useState(() => location.hash), last = useRef<Place>('choose');
  useEffect(() => { const go = () => setHash(location.hash); addEventListener('hashchange', go); return () => removeEventListener('hashchange', go); }, []);
  const only = state && onlyOne(state), ask = source.ask;
  useEffect(() => { if (only && !busy && !source.trouble) void ask({ do: 'fetch', address: state!.repository!.address, ...only }); }, [only?.branch, only?.folder, busy, source.trouble]);
  const site = !!state?.site, before = useRef<State>(undefined);
  if (state && !state.site) before.current = state;
  // Home says that it is in, and what people do next. An address that isn’t one of these steps is where they wanted to go.
  useEffect(() => { if (!site) return; if (location.hash.startsWith(START)) history.replaceState(null, '', HOME); onOpen(); }, [site]);
  if (!state) return <Desk person={person} onSignOut={onSignOut}>{source.lost ? <Step title="Can’t read where your site comes from" lead="The server didn’t answer. Nothing was changed." trouble={null} main={{ of: ['Try again'] }} onGo={() => void source.read()} /> : <p className="wb-vh" role="status">Reading what is here…</p>}</Desk>;

  // The last step stays as it was, still at work, until the admin is here.
  if (state.site) return <Desk person={person} onSignOut={onSignOut}>{before.current?.found ? <Here source={{ ...source, state: before.current, asked: 'bring-in', busy: true, trouble: undefined }} onBack={() => {}} /> : null}<p className="wb-vh" role="status">{state.site.name} is in. Opening it…</p></Desk>;
  // While a server is being asked, someone stays where they pressed the button. If no answer comes, what they typed about a key stays too.
  const now = placeOf(state, formIn(hash)), at = state.busy === 'reading' && ['address', 'server', 'key', 'none'].includes(last.current) || now === 'address' && last.current === 'key' && state.repository?.ssh && ['unavailable', 'too-long', 'busy'].includes(state.trouble?.code ?? '') ? last.current : now;
  last.current = at;
  const onBack = () => { if (busy && !state.busy) return; if (location.hash !== START) location.hash = START; if (state.way) void ask({ do: 'back' }); else source.mend(); };
  // What was typed so far goes with the step. Keys that were added stay, and a new site can be connected later.
  const onSkip = () => { if (busy && !state.busy) return; location.hash = `${START}/new`; if (state.way) void ask({ do: 'back' }); else source.mend(); };
  const has = { source, onBack }, git = { ...has, ...(state.way === 'git' || !state.way ? { onSkip } : {}) };
  return <Desk person={person} onSignOut={onSignOut}>
    {at === 'choose' ? <Choose source={source} /> : at === 'new' ? <New {...has} /> : at === 'where' ? <Where {...has} /> : at === 'folder' ? <Folder {...has} />
      : at === 'address' ? <Address {...git} /> : at === 'server' ? <ServerStep {...git} /> : at === 'key' ? <KeyStep {...git} /> : at === 'part' ? <Part {...git} /> : at === 'none' ? <NotASite {...git} />
        : at === 'getting' ? <Getting {...git} /> : at === 'check' ? <Check {...git} /> : <Here {...has} />}
    <PasswordAgain source={source} />
  </Desk>;
}
