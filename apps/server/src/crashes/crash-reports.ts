// Files a crash as an issue on Loom's GitHub repository, with the person's own `gh`. The
// same crash has one issue: this looks for its mark among those that are there first.

import { homedir } from "node:os";
import type { CrashOutcome, CrashReport } from "@loom/contract";
import { z } from "zod";
import { CommandError, runGh } from "../git/git-runner.ts";
import type { Build } from "./build.ts";
import { ticketOf } from "./ticket.ts";

const issues = "repos/pascalklassen/loom/issues";

const issue = z.object({
  number: z.int().positive(),
  html_url: z.url(),
  body: z.string().nullable(),
  state: z.enum(["open", "closed"]),
  state_reason: z.string().nullish(),
  closed_at: z.string().nullish(),
});
type Issue = z.infer<typeof issue>;

const nobodyKnows = (): Promise<Build> => Promise.resolve({ is: "unknown" });

export class CrashReports {
  readonly #build: () => Promise<Build>;
  /** By their marks. A second window, or the same crash again, waits for the first one's answer. */
  readonly #reported = new Map<string, Promise<CrashOutcome>>();

  constructor(build: () => Promise<Build> = nobodyKnows) {
    this.#build = build;
  }

  async report(report: CrashReport): Promise<CrashOutcome> {
    const build = await this.#build();
    if (build.is !== "known" && !report.insisted) return { state: "held", why: build.is };
    const { mark } = ticketOf(report, build, { system: process.platform });
    const pending = this.#reported.get(mark);
    if (pending) {
      const earlier = await pending;
      if (earlier.state === "filed") return { ...earlier, state: "known" };
      if (earlier.state !== "failed") return earlier;
    }
    const outcome = this.#file(report, build, mark).catch(whyNot);
    this.#reported.set(mark, outcome);
    return outcome;
  }

  async #file(report: CrashReport, build: Build, mark: string): Promise<CrashOutcome> {
    // The newest first. Every one of these is a bug, so its label finds them.
    const listed = await gh([`${issues}?labels=bug&state=all&per_page=100`]);
    const same = z
      .array(issue)
      .parse(JSON.parse(listed))
      .filter(({ body }) => body?.includes(`<!-- ${mark} -->`));
    const open = same.find(({ state }) => state === "open");
    if (open) return found("known", open);
    const [closed] = same;
    if (closed && !cameBack(closed, build)) return found("closed", closed);

    const { title, body } = ticketOf(report, build, {
      system: process.platform,
      ...(closed ? { before: closed.number } : {}),
    });
    const made = await gh(
      ["--method", "POST", issues, "--input", "-"],
      JSON.stringify({ title, body, labels: ["bug", "needs-triage"] }),
    );
    return found("filed", issue.parse(JSON.parse(made)));
  }
}

const found = (state: "filed" | "known" | "closed", { number, html_url: url }: Issue) => ({
  state,
  number,
  url,
});

/** Whether this Loom has what closed it, and crashed all the same. One that won't be fixed stays closed. */
const cameBack = ({ state_reason: reason, closed_at: at }: Issue, build: Build): boolean =>
  reason !== "not_planned" && build.is === "known" && build.at > Date.parse(at ?? "");

const gh = async (args: readonly string[], input?: string): Promise<string> => {
  const { stdout } = await runGh(["api", ...args], {
    cwd: homedir(),
    kind: "network",
    timeoutMs: 30_000,
    ...(input === undefined ? {} : { input }),
  });
  return stdout;
};

function whyNot(error: unknown): CrashOutcome {
  if (!(error instanceof CommandError)) throw error;
  console.error("[crashes] Couldn't file a report:", error.message);
  if (error.failure === "spawn") return { state: "failed", why: "no-gh" };
  const signedOut = /gh auth login|HTTP 401/.test(error.stderr);
  return { state: "failed", why: signedOut ? "signed-out" : "unreachable" };
}
