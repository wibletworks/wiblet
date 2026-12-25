// SPDX-License-Identifier: MIT
// What a file of a site is when it is imported: a style sheet is its words, and a font or a picture is an address.
declare module '*.css' { const words: string; export default words }
declare module '*.svg' { const address: string; export default address }
declare module '*.png' { const address: string; export default address }
declare module '*.jpg' { const address: string; export default address }
declare module '*.jpeg' { const address: string; export default address }
declare module '*.webp' { const address: string; export default address }
declare module '*.gif' { const address: string; export default address }
declare module '*.woff2' { const address: string; export default address }
declare module '*.woff' { const address: string; export default address }
declare module '*.ttf' { const address: string; export default address }
declare module '*.otf' { const address: string; export default address }
