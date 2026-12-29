// Words that are the same in a window and in what the server says.

/** "1 Page", "5 Pages". */
export const counted = (many: number, one: string): string =>
  `${many} ${one}${many === 1 ? "" : "s"}`;

/** What a chat that belongs to no Project says where others name theirs. */
export const allProjects = "All Projects";
