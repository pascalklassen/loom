// How often a failed test runs again: twice in CI and in the pre-push hook
// (LOOM_RETRY), gates where a busy machine can slow a sound test past its
// timeout; never in a plain local run, where a flaky test should be seen and
// fixed. In CI a test that passes only on a retry is flagged as flaky
// (flaky-annotations.mjs); retries are not a fix.
const isGate = Boolean(process.env.CI || process.env.LOOM_RETRY);
export const retry = isGate ? 2 : 0;

// How long a test of a Node project may take when it doesn't say so itself. A test that
// starts the server twice takes 3 seconds on one of GitHub's Windows machines and more than
// Vitest's 5 on another, where no retry helps.
export const testTimeout = isGate ? 20_000 : 5_000;
