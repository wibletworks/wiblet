import { longText, title } from 'wiblet';

export function Words() {
  return <article>
    <h1>{title}</h1>
    <p>{longText('body')}</p>
  </article>;
}
