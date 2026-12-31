import { definePage } from 'wiblet'

export const SearchBox = () => <form role="search" action="/search"><input type="search" name="q" aria-label="Search the guides" /></form>
export const search = definePage({ title: 'Search', path: '/search', source: 'test/example/src/search.tsx', seo: { hidden: true }, component: () => <><h1>Search the guides</h1><SearchBox /></> })
