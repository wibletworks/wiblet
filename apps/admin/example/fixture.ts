import type { Body, RecordSchema } from '../src/contracts.ts';

/** Entirely invented. Alder Street Rooms, its people and its artists do not exist. */
const picture = (sky: string, sea: string, mark: string) => `data:image/svg+xml,${encodeURIComponent(
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 500"><path fill="${sky}" d="M0 0h400v500H0z"/><path fill="${sea}" d="M0 310c90-40 150 30 230 0s120-30 170-6v196H0z"/><path fill="none" stroke="${mark}" stroke-width="9" d="M40 210q80-70 160 0t160 0M40 250q80-70 160 0t160 0"/></svg>`)}`;

export const assets = [
  { value: 'tide-lines', label: 'tide-lines.svg', src: picture('#dfe5df', '#38586a', '#1d2a30') },
  { value: 'tide-lines-red', label: 'tide-lines-red.svg', src: picture('#e9d9c6', '#a4472c', '#321a12') },
  { value: 'river-banks', label: 'river-banks.svg', src: picture('#e6e2cf', '#566b3c', '#2a321d') },
];

export const schema: RecordSchema = {
  label: 'Exhibition',
  titleField: 'title',
  fields: [
    { id: 'title', label: 'Title', type: 'text', display: 'title' },
    { id: 'opens', label: 'Opens', type: 'date' },
    { id: 'closes', label: 'Closes', type: 'date', notBefore: 'opens' },
    { id: 'artist', label: 'Artist', type: 'choice', options: [{ value: 'alex-lee', label: 'Alex Lee' }, { value: 'sam-ray', label: 'Sam Ray' }] },
    { id: 'cover', label: 'Cover image', type: 'image', options: assets },
    { id: 'summary', label: 'Description', type: 'long-text' },
  ],
};

/** What the synthetic test site serves at the start. */
export const served: { [recordId: string]: Body } = {
  tides: {
    title: 'Tides', opens: '2027-02-05', closes: '2027-04-04', artist: 'alex-lee',
    cover: { asset: 'tide-lines', alt: 'Two dark lines above a blue sea.' },
    summary: 'Forty drawings of the same stretch of water, one for each day of a spring.',
  },
  // Opens on the same day as Tides, so matching on the printed text would pick the wrong record.
  banks: {
    title: 'Banks', opens: '2027-02-05', closes: '2027-03-14', artist: 'sam-ray',
    cover: { asset: 'river-banks', alt: 'Two dark lines above a green bank.' },
    summary: 'Clay and willow from three rivers.',
  },
};

/** Colleagues’ unfinished work, already in the draft and not served anywhere. */
export const unfinished = [
  { actor: 'Tom', recordId: 'tides', fieldId: 'cover', value: { asset: 'tide-lines-red', alt: 'Two dark lines above a red sea.' } },
  { actor: 'Ana', recordId: 'tides', fieldId: 'summary', value: 'Forty drawings of the same stretch of water. The order they hang in is still being decided.' },
];
