// What several Views on a screen would each work out from the same is worked out once.

/** So many answers are kept for one thing: Views of one Database can differ in what else they read. */
const kept = 4;

/**
 * Has everyone who asks with the very same things get the same answer. It is kept for as long
 * as `of` is held elsewhere, so nothing stays because of it.
 */
export function shared<Of extends object, Others extends readonly unknown[], Answer>(
  work: (of: Of, ...others: Others) => Answer,
): (of: Of, ...others: Others) => Answer {
  const answers = new WeakMap<Of, { others: Others; answer: Answer }[]>();
  return (of, ...others) => {
    const known = answers.get(of) ?? [];
    const same = known.find(
      (each) =>
        each.others.length === others.length &&
        each.others.every((other, index) => Object.is(other, others[index])),
    );
    if (same) return same.answer;
    const answer = work(of, ...others);
    answers.set(of, [{ others, answer }, ...known].slice(0, kept));
    return answer;
  };
}
