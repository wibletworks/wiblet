// What the website is made of. Take a line out here, and its file, and that part is gone.
import { defineSite, useShared } from 'wiblet'
import { forms } from 'wiblet/forms'
import { blog, posts } from './blog.tsx'
import { contact, contactForm } from './contact.tsx'
import { Layout, shared } from './layout.tsx'
import about from './pages/about.tsx'
import home from './pages/home.tsx'
import { subscribers } from './plugins/subscribers/index.tsx'

export default defineSite({
  // People can change both in the admin.
  name: 'My website',
  titles: '{page} | {site}',
  layout: Layout,
  shared,
  // Each name ties a page or a collection to its content, so keep it when you change a title or a path.
  pages: { home, about, blog, contact },
  collections: { posts },
  plugins: [forms({ forms: { contact: contactForm } }), subscribers()],
  notFound: () => <><h1>{useShared(shared).missing}</h1><p><a href="/">Go to the start</a></p></>,
})
