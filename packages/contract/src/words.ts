// Amounts in words, the same in a window and in what the server tells an agent.

/** "1 Page", "5 Pages". */
export const counted = (many: number, one: string): string =>
  `${many} ${one}${many === 1 ? "" : "s"}`;
