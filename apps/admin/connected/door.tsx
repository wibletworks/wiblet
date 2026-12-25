import { Lockup } from '../src/index.ts';
import { SourceCode } from './source.tsx';

/** A screen for someone who isn’t in yet. `foot` can come later: its place is kept. */
export function Door({ title, foot, children }: { title: string; foot?: string; children: React.ReactNode }) {
  return <div className="wb-app wb-door"><main><Lockup /><h1>{title}</h1>{children}{foot !== undefined && <p className="wb-foot">{foot}</p>}<SourceCode /></main></div>;
}
