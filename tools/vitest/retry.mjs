// How often a failed test runs again: twice in CI, where a busy runner can
// slow a sound test past its timeout, and never locally, where a flaky test
// should be seen and fixed. A test that passes only on a retry is flagged as
// flaky (flaky-annotations.mjs); retries are not a fix.
export const retry = process.env.CI ? 2 : 0;
