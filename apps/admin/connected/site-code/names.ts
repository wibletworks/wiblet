/** Where the server gives out the frame that the site’s code runs behind, with its policy (page.ts). */
export const SITE_CODE = '/workbench/site-code';
/** What the frame tells the admin’s page once: that the worker is there, with a line to it, or that there can’t be one. */
export const HERE = 'wiblet:site-code:here', FAILED = 'wiblet:site-code:failed';
