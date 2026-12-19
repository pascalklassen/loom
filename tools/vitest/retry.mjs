// How often a failed test runs again: twice in CI and in the pre-push hook
// (LOOM_RETRY), gates where a busy machine can slow a sound test past its
// timeout; never in a plain local run, where a flaky test should be seen and
// fixed. In CI a test that passes only on a retry is flagged as flaky
// (flaky-annotations.mjs); retries are not a fix.
export const retry = process.env.CI || process.env.LOOM_RETRY ? 2 : 0;
