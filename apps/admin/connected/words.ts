/** What a site calls something, as it reads inside a sentence. Initials such as DJ stay as they are. */
export const lower = (label: string) => label.replace(/^\p{Lu}(?!\p{Lu})/u, c => c.toLowerCase());
export const a = (label: string) => `${/^[aeiou]/i.test(label) ? 'an' : 'a'} ${lower(label)}`;
export const several = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
export const and = (words: string[]) => words.length < 2 ? words.join('') : `${words.slice(0, -1).join(', ')} and ${words.at(-1)}`;
