import { useEffect, useRef, useState } from 'react';
import type { Person } from '../connection.ts';
import type { SourceLink } from './contract.ts';
import { Desk, Step } from './frame.tsx';
import { Address, KeyStep, Part, ServerStep } from './git.tsx';
import { Check, Choose, Folder, Getting, Here, New, Ready, Where } from './screens.tsx';
import { PasswordAgain, useSource } from './use-source.tsx';
import { formIn, onlyOne, placeOf, START, type Place } from './where.ts';

/**
 * What an owner has in place of the admin until there is a site. Which step it is comes from the server’s state alone, and
 * a form that nothing was sent from yet from the address. ../../../../docs/architecture/22a-first-launch.md says what each step is for.
 */
export function FirstLaunch({ link, person, onOpen, onSignOut }: { link: SourceLink; person: Person; /** They go to the admin. A link that was pressed sets the address itself. */ onOpen(): void; onSignOut?(): void }) {
  const source = useSource(link), { state, busy } = source, [hash, setHash] = useState(() => location.hash), last = useRef<Place>('choose');
  useEffect(() => { const go = () => setHash(location.hash); addEventListener('hashchange', go); return () => removeEventListener('hashchange', go); }, []);
  const only = state && onlyOne(state), ask = source.ask;
  useEffect(() => { if (only && !busy && !source.trouble) void ask({ do: 'fetch', ...only }); }, [only?.branch, only?.folder, busy, source.trouble]);
  if (!state) return <Desk person={person} onSignOut={onSignOut}>{source.lost ? <Step title="Can’t read where your site comes from" lead="The server didn’t answer. Nothing was changed." trouble={null} main={{ of: ['Try again'] }} onGo={() => void source.read()} /> : <p className="wb-vh" role="status">Reading what is here…</p>}</Desk>;

  // While a server is being asked, someone stays where they pressed the button.
  const now = placeOf(state, formIn(hash)), at = state.busy === 'reading' && ['address', 'server', 'key'].includes(last.current) ? last.current : now;
  last.current = at;
  const onBack = () => { if (busy && !state.busy) return; if (location.hash !== START) location.hash = START; if (state.way) void ask({ do: 'back' }); else source.mend(); };
  const has = { source, onBack };
  return <Desk person={person} onSignOut={onSignOut}>
    {at === 'choose' ? <Choose source={source} /> : at === 'new' ? <New {...has} /> : at === 'where' ? <Where {...has} /> : at === 'folder' ? <Folder {...has} />
      : at === 'address' ? <Address {...has} /> : at === 'server' ? <ServerStep {...has} /> : at === 'key' ? <KeyStep {...has} /> : at === 'part' ? <Part {...has} />
        : at === 'getting' ? <Getting {...has} /> : at === 'check' ? <Check {...has} /> : at === 'here' ? <Here {...has} /> : <Ready state={state} onOpen={onOpen} />}
    <PasswordAgain source={source} />
  </Desk>;
}
