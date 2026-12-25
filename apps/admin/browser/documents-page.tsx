import { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import type { Connection } from '../connected/connection.ts';
import type { Document } from '../connected/document-connection.ts';
import { DocumentsScreen } from '../connected/documents.tsx';
import { DOCUMENTS, MEDIA } from '../connected/picture-library.tsx';
import { PicturesScreen } from '../connected/pictures.tsx';
import { Shell } from '../src/ui/Shell.tsx';

// Transport double only. Hold the next shelf reads after an upload, as a slow list can arrive
// after "Look at it" has already opened its address from Pictures.
const documents: Document[] = [{ id: 'price', label: 'Price list', type: 'pdf', revision: 0, bytes: 50, at: '2026-12-24T12:00:00Z', mayRemove: true, uses: [] }];
let delay: Promise<void> | undefined;
let release = () => {};
addEventListener('shelf-ready', () => { release(); delay = undefined; });
const link = {
  keep: () => ({ load: () => null, store: () => {} }),
  exchange: async (path: string) => {
    if (path === '/api/pictures') return { status: 200, said: { mayAdd: true, pictures: [] } };
    if (path === '/api/documents') {
      await delay;
      return { status: 200, said: { mayAdd: true, limits: { each: 1000, all: 10000 }, documents: [...documents] } };
    }
    if (path.startsWith('/api/documents?')) {
      const label = new URLSearchParams(path.split('?')[1]).get('name')!;
      documents.push({ ...documents[0]!, id: 'programme', label });
      delay = new Promise<void>(resolve => { release = resolve; });
      return { status: 201, said: { id: 'programme' } };
    }
    throw Error('Unexpected request ' + path);
  }
} as unknown as Connection;

function Demo() {
  const [at, change] = useState(location.hash || MEDIA);
  useEffect(() => {
    const read = () => change(location.hash || MEDIA);
    addEventListener('hashchange', read);
    return () => removeEventListener('hashchange', read);
  }, []);
  const Screen = at.startsWith(DOCUMENTS) ? DocumentsScreen : PicturesScreen;
  return <Shell site={{ name: 'Practice', address: 'Synthetic example' }} sections={[]} person={{ role: 'Editor' }} status="Practice only">
    <Screen link={link} at={at} adds place={() => ({ href: '#', field: '', kind: '' })} />
  </Shell>;
}
createRoot(document.getElementById('root')!).render(<Demo />);
