import type { Entry } from 'wiblet';
import { inWords } from '../dates';

/** The page of one workshop. Its fields are in wiblet.json. */
export function Workshop({ entry }: { entry: Entry }) {
  const day = entry.date('day'), summary = entry.longText('summary');
  return <article>
    <h1>{entry.title}</h1>
    {day.filled && <p className="lead">{day.as(inWords)}</p>}
    {entry.picture('cover')}
    {summary.filled && <p>{summary}</p>}
  </article>;
}
