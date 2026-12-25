// What a font or a picture is when it is imported. Your editor reads this, and Wiblet doesn't.
declare module '*.woff' { const address: string; export default address }
declare module '*.svg' { const address: string; export default address }
