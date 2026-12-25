import { exhibitions } from './exhibitions.ts';
import { css, declare, design, details, html, longText, menu, page, picture, raw, template, text, title } from './wiblet.ts';

// What people edit in Wiblet. Each field is written where the page has it, with the words it starts with. After the first import those
// words belong to whoever edits the site, and a change here doesn’t reach them.

const lead = { label: 'Opening words' };

export const home = page('home', '/', 'Exhibitions', html`${text('lead', 'New work in an old quarry.', lead).unlessEmpty(words => html`<h1>${words}</h1>`)}<p class="lead">Down the steps, mind the last one.</p>${now => raw(exhibitions(now).list())}`,
  { template: 'front', label: 'Front page', help: 'Opening words over the list of exhibitions.' });

export const visit = page('visit', '/visit', 'Visit', html`<article><h1>${title}</h1>
  ${text('lead', 'Come by the lower gate.', lead).unlessEmpty(words => html`<p class="lead">${words}</p>`)}
  ${picture('photo', { asset: 'cut-stone', alt: 'Three pale steps cut into a grey rock face.' }, { label: 'Picture' }).unlessEmpty(photo => html`<div class="cover">${photo}</div>`)}
  ${text('hours', 'Friday to Sunday, eleven until dusk', { label: 'Opening hours' }).unlessEmpty(hours => html`<p class="hours">${hours}</p>`)}
  ${longText('text', 'There are ninety steps and one lift. The lift is slow and has a chair in it.\n\nDogs can wait in the shade by the weighbridge.').unlessEmpty(words => html`<p class="words">${words}</p>`)}
</article>`, { help: 'A heading, opening words, a picture, your opening hours and text.' });

/** A design that more than one page can have. Its fields are written once, and each page brings its own words. */
export const words = template('words', 'Words', html`<article><h1>${title}</h1>
  ${text('lead').unlessEmpty(words => html`<p class="lead">${words}</p>`)}
  ${longText('text').unlessEmpty(words => html`<p class="words">${words}</p>`)}
</article>`, { help: 'A heading, opening words and text.' });

export const about = words.page('about', '/about', 'About the quarry', {
  lead: 'Nobody has cut stone here since 1961.',
  text: 'The gallery began with two borrowed lamps and a door that didn’t shut. It has four rooms now.',
});

// What is on every page.
export const name = details.text('gallery', 'Quarry Steps', { label: 'Name' }).unlessEmpty(gallery => html`<span>${gallery}</span>`);
export const nav = menu('main', 'Main menu', [home, visit, { label: 'About', entry: about }])
  .as(links => links.map(l => html`<li><a href="${l.href}"${l.here && raw(' aria-current="page"')}>${l.label}</a></li>`))
  .unlessEmpty(links => html`<nav aria-label="Main"><ul>${links}</ul></nav>`);
export const contact = html`${[
  details.text('place', 'Lower Gate, Quarry Lane', { label: 'Address' }), details.text('phone', '01632 960 118'), details.text('email', 'steps@example.test'),
].map(detail => detail.unlessEmpty(words => html`<span>${words}</span>`))}`;

/** What the owner chose, as the few names the site’s styles use. */
export const settings = css`:root{--accent:${design.colour('accent', '#7a3b1d', { label: 'Accent colour' })};--paper:${design.colour('paper', '#eef0ec', { label: 'Background colour' })};--letters:${
  design.option('letters', { book: 'Book letters', plain: 'Plain letters' }, 'book').as(letters => letters === 'plain' ? 'system-ui,sans-serif' : 'Georgia,serif')}}`;

/** Everything above. What isn’t in this list isn’t on the site. Whoever makes a page is offered the designs in this order. */
export const kept = declare(visit, words, home, about, name, nav, contact, settings);
