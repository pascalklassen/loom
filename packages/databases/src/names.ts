// When two names are the same: whoever set one up twice couldn't tell them apart.

export const sameName = (a: string, b: string): boolean => plain(a) === plain(b);
const plain = (name: string) => name.trim().toLowerCase();
