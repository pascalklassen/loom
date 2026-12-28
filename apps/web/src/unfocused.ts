/** Whether nothing holds the focus that could use it: what held it was withheld or taken away. */
export function isUnfocused(): boolean {
  const { activeElement, body } = document;
  return !activeElement || activeElement === body || activeElement.matches(":disabled");
}
