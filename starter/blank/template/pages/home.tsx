import { longText, text } from 'wiblet';

export function Home() {
  // Each of these is a field that people can change in Wiblet: its ID, and the words it starts with.
  const heading = text('heading', 'Hello');
  const intro = longText('intro', 'This page is yours to write.');
  return <>
    <h1>{heading}</h1>
    {intro.filled && <p>{intro}</p>}
  </>;
}
