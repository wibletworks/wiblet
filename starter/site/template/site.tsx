import { entryPages, page, site, template } from 'wiblet';
import { Layout } from './layout';
import { Home } from './pages/home';
import { NotFound } from './pages/not-found';
import { Words } from './pages/words';
import { Workshop } from './pages/workshop';

const home = page('home', '/', 'Home', Home);

// A design that people can choose for a new page. Two pages have it from the start.
const words = template('words', 'Words', Words, { help: 'A heading and text.' });
const about = words.page('about', '/about', 'About', { body: 'Four benches, two wheels and a kettle.\n\nWe opened in the old bus garage, and the roof still sings when it rains.' });
const visit = words.page('visit', '/visit', 'Visit', { body: 'Ring the bell by the green door.' });

export const { parts, pages, render } = site({
  layout: props => <Layout links={[home, about, visit]} {...props} />,
  pages: [home, about, visit, words, entryPages('/workshops', Workshop)],
  notFound: NotFound,
});
