import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import '../src/ui/admin.css';
import '../connected/tour.css';
import type { Kept } from '../connected/tour/progress.ts';
import type { Step } from '../connected/tour/steps.ts';
import { goTo, TourPanel } from '../connected/tour/tour.tsx';

/** For tour.check.ts only. The card over work that has a field and a preview, and steps that are only known when the check says so. Nothing is kept. */
const steps: Step[] = [{ id: 'home', title: 'Home', says: 'One.', href: '#/home' }, { id: 'media', title: 'Media', says: 'Two.', href: '#/media' }, { id: 'help', title: 'Help', says: 'Three.', href: '#/help' }];
function Harness() {
  const [kept, set] = useState<Kept | null>(null), [known, setKnown] = useState(false), tour = { kept, set };
  Object.assign(window, { know: setKnown });
  return <div className="wb-app"><TourPanel tour={tour} steps={known ? steps : []} at="#/home" />
    <main id="wb-main" tabIndex={-1}><button type="button" onClick={() => goTo(tour, steps[1]!)}>Begin</button><label>Title <input /></label>
      <iframe title="Preview" sandbox="allow-scripts" srcDoc="<!doctype html><h1 contenteditable='plaintext-only'>Tides</h1>" /></main></div>;
}
createRoot(document.getElementById('root')!).render(<Harness />);
