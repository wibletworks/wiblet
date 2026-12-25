import { useMemo, useState } from 'react';
import { createRoot } from 'react-dom/client';
import '../src/ui/admin.css';
import { PreviewFrame, type PreviewAdapter, type PreviewSource } from '../src/index.ts';

/** For looking.check.ts only. A page that someone looks at while it changes. Everything is in this page’s memory. */
const source: PreviewSource = { kind: 'draft', body: {} };
interface Shown { path: string; html: string; mode: 'edit' | 'browse'; land?: { n: number; step: string; at: string | null; back: boolean } }
function Harness() {
  const [now, set] = useState<Shown>({ path: '/', html: '', mode: 'browse' });
  Object.assign(window, { show: (more: Partial<Shown>) => set(was => ({ ...was, ...more })) });
  const adapter = useMemo((): PreviewAdapter => ({ pages: () => [], showing: async () => [], render: async () => ({ html: now.html, occurrences: [...now.html.matchAll(/data-wb-occurrence="([^"]+)"/g)].map(m => ({ id: m[1]!, fieldIds: ['title'] })) }) }), [now.html]);
  return <div className="wb-app" style={{ display: 'block' }}><main style={{ height: '100vh' }}>{now.html && <PreviewFrame adapter={adapter} recordId="r" path={now.path} source={source} mode={now.mode} fit="fill" pointing={null} label="" nameFields={() => 'Title'}
    reveal={0} focus={0} {...(now.land ? { land: now.land } : {})} onPoint={() => {}} onKey={k => Object.assign(window, { key: k })} onBrowse={href => Object.assign(window, { went: href })} />}</main></div>;
}
createRoot(document.getElementById('root')!).render(<Harness />);
