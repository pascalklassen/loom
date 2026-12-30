// Types that hold the text files together: German has the texts English has, no more and no
// fewer, and each names the same {{arguments}}.

/** The same texts, whatever they say. */
export type AsIn<Texts> = {
  readonly [Name in keyof Texts]: Texts[Name] extends string ? string : AsIn<Texts[Name]>;
};

/** The arguments a text names: "from" and "to" of "Renamed {{from}} to {{to}}". */
type ArgumentsOf<Text> = Text extends `${string}{{${infer Named}}}${infer Rest}`
  ? Named | ArgumentsOf<Rest>
  : never;

/** The names of the texts whose arguments differ; never where all are the same. */
export type Differing<One, Other> = {
  [Name in keyof One & keyof Other]: One[Name] extends string
    ? [ArgumentsOf<One[Name]>, ArgumentsOf<Other[Name]>] extends [
        ArgumentsOf<Other[Name]>,
        ArgumentsOf<One[Name]>,
      ]
      ? never
      : Name
    : Differing<One[Name], Other[Name]>;
}[keyof One & keyof Other];

/** An error here names the texts that differ. */
export type None<Names extends never> = Names;
