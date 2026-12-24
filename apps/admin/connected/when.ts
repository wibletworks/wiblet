const day = new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium' }), both = new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium', timeStyle: 'short' });
/** A moment as this browser’s own clock has it. */
export const when = (iso: string) => both.format(new Date(iso));
export const onDay = (iso: string) => day.format(new Date(iso));
