/** What a site calls something, as it reads inside a sentence. Initials such as DJ stay as they are. */
export const lower = (label: string) => label.replace(/^\p{Lu}(?!\p{Lu})/u, c => c.toLowerCase());
export const a = (label: string) => `${/^[aeiou]/i.test(label) ? 'an' : 'a'} ${lower(label)}`;
