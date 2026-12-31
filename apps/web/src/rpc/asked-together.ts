// What many parts of a screen ask for at the same time, each for one thing, as one question.

/** `ask` answers with those it knows; any other comes to undefined. */
export function askedTogether<Answer extends { id: string }>(
  ask: (ids: string[]) => Promise<readonly Answer[]>,
  most = Infinity,
): (id: string) => Promise<Answer | undefined> {
  let batch: { ids: Set<string>; answer: Promise<Map<string, Answer>> } | undefined;
  return (id) => {
    if (!batch || batch.ids.size >= most) {
      const ids = new Set<string>();
      const answer = new Promise((resolve) => setTimeout(resolve)).then(async () => {
        if (batch?.ids === ids) batch = undefined;
        return new Map((await ask([...ids])).map((each) => [each.id, each]));
      });
      batch = { ids, answer };
    }
    batch.ids.add(id);
    return batch.answer.then((answers) => answers.get(id));
  };
}
