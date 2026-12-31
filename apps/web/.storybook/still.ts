// While a story is set up and played nothing in it moves, as for someone who asked their
// system for less motion: what comes is there and what goes is gone, so its play function
// looks at either at once, and no picture is taken of something on its way. A story about
// the motion itself has `parameters: { moves: true }`.

export function holdStill({ parameters }: { parameters: { moves?: boolean } }): void {
  document.documentElement.toggleAttribute("data-still", !parameters.moves);
}

export function moveAgain(): void {
  document.documentElement.removeAttribute("data-still");
}
