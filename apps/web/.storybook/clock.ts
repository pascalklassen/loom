// The clock of stories. Ages show in many of them ("25 minutes ago"), so the real
// time would make their pictures differ from run to run. `Date.now()` stands
// still at `storyNow` while stories load, so sample data made with it is as old
// as it says, and starts from there again with each story. It runs on within
// one, for what counts seconds.

export const storyNow = Date.UTC(2026, 11, 15, 12);

let startedAt: number | null = null;

Date.now = () => storyNow + (startedAt === null ? 0 : Math.round(performance.now() - startedAt));

/** A `beforeEach`: the story starts at `storyNow`. */
export function startClock(): () => void {
  startedAt = performance.now();
  return () => {
    startedAt = null;
  };
}
