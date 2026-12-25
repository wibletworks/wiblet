import { picture, text, useEntries } from 'wiblet';
import { inWords } from '../dates';

export function Home() {
  // Ask for each field at the top, like a hook. Then use it anywhere below.
  const heading = text('heading', 'Make something under a tin roof');
  const lead = text('lead', 'Pottery, chairs and a kettle that is always on.', { label: 'Opening line' });
  const photo = picture('photo', { asset: 'roof', alt: 'A red brick workshop with a grey tin roof.' });
  const workshops = useEntries();
  return <>
    <h1>{heading}</h1>
    {lead.filled && <p className="lead">{lead}</p>}
    {photo}
    <h2>Workshops</h2>
    {workshops.length === 0 && <p>Nothing is planned yet.</p>}
    <ul className="workshops">
      {workshops.map(w => <li key={w.id}><a href={w.path}>{w.title}</a> {w.date('day').as(inWords)}</li>)}
    </ul>
  </>;
}
