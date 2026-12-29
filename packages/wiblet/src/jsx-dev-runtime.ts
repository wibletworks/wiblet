// While a website runs on someone's own computer, each element says where in the code it was written. React's own runtime does the rest, and a live website never has this.
import { relative } from 'node:path'
import { Fragment, jsxDEV as make } from 'react/jsx-dev-runtime'

export { Fragment }

/** The website's folder. site.ts sets it. */
const root = process.env.WIBLET_CODE_ROOT

export const jsxDEV: typeof make = (type, props, key, isStatic, source, self) =>
  make(type, typeof type === 'string' && source && root ? { ...props as object, 'data-wiblet-code': `${relative(root, source.fileName!).replaceAll('\\', '/')}:${source.lineNumber}:${source.columnNumber}` } : props, key, isStatic, source, self)
