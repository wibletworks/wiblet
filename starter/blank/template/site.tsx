import { page, site } from 'wiblet';
import { Layout } from './layout';
import { Home } from './pages/home';
import { NotFound } from './pages/not-found';

const home = page('home', '/', 'Home', Home);

export const { parts, pages, render } = site({
  layout: Layout,
  pages: [home], // Every page of the site is in this list.
  notFound: NotFound,
});
