import { createRoot } from 'react-dom/client';
import { useState } from 'react';
import '../src/ui/admin.css';
import '../connected/connected.css';
import { schema } from '../example/fixture.ts';
import { Agents } from '../connected/agents.tsx';
import { connect, whoIsHere, type Entry } from '../connected/connection.ts';

/** For agents.check.ts only. The real screen and connection, without sign-in or navigation around them. */
const person = (await whoIsHere())!;
const ends: ((why: string) => void)[] = [];
const link = connect({ person, onEnd: why => ends.forEach(tell => tell(why)) });
const entries: Entry[] = (await link.entries())!;
function Harness() {
  const [over, setOver] = useState('');
  ends.push(setOver);
  return <div className="wb-app" style={{ display: 'block' }}><main id="wb-main" tabIndex={-1} style={{ height: '100vh' }}>{over ? <h1>Connection {over}</h1> : <Agents {...{ person, link, entries }} editAt={(c, id) => c && !c.main ? `#/in/${c.id}/${id}` : `#/exhibitions/${id}`} contained={location.hash === '#contained'} schema={location.hash === '#shows' ? { ...schema, label: 'Show', plural: 'Shows' } : schema} />}</main></div>;
}
createRoot(document.getElementById('root')!).render(<Harness />);
