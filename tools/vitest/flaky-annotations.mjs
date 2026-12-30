// In CI a failed test is run again (`retry` in vitest.config.ts), so a flaky
// test no longer turns a run red. So that it isn't forgotten either, each one
// that passed only on a retry becomes a warning on the run and its PR. The
// github-actions reporter lists them again in the job summary.

/** @import { Reporter, TestCase } from "vitest/node" */

/** @implements {Reporter} */
export default class FlakyAnnotations {
  /** @param {TestCase} testCase */
  onTestCaseResult(testCase) {
    const diagnostic = testCase.diagnostic();
    if (!diagnostic?.flaky) return;
    const line = testCase.location?.line;
    const where = `file=${testCase.module.moduleId}${line ? `,line=${line}` : ""}`;
    const retries = `${diagnostic.retryCount} ${diagnostic.retryCount === 1 ? "retry" : "retries"}`;
    const name = escape(`${testCase.project.name}: ${testCase.fullName}`);
    // Nothing else in the log says what went wrong the first time.
    const why = escape(testCase.result().errors?.[0]?.message ?? "no error was noted");
    const said = `${name} passed after ${retries}. Before that: ${why}`;
    process.stdout.write(`::warning ${where},title=Flaky test::${said}\n`);
  }
}

/**
 * A workflow command's message, with the characters that end it escaped.
 *
 * @param {string} text
 */
function escape(text) {
  return text.replaceAll("%", "%25").replaceAll("\r", "%0D").replaceAll("\n", "%0A");
}
