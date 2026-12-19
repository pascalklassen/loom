import { describe, expect, test } from "vitest";
import type { Session } from "./session.ts";
import { sessionState } from "./session.ts";
import type { CommandRun, WorkspaceState } from "./workspace.ts";
import { workspaceState } from "./workspace.ts";
import {
  workspaceAction,
  workspaceActions,
  workspaceSession,
  workspaceStateFacts,
  type WorkspaceAction,
  type WorkspaceFacts,
  type WorkspaceRefusal,
} from "./workspace-lifecycle.ts";

function check(state: CommandRun["state"]): CommandRun {
  return {
    id: "00000000-0000-4000-8000-000000000000",
    kind: "check",
    command: "pnpm check",
    state,
    exitCode: null,
    output: "",
    startedAt: 0,
    endedAt: null,
  };
}

/** A Workspace in `state`; its Session exists from `open` on, as on the server. */
function workspace(state: WorkspaceState, overrides: Partial<WorkspaceFacts> = {}): WorkspaceFacts {
  const started = ["open", "landing", "closing", "close-failed", "closed"].includes(state);
  return { state, sessionId: started ? "session" : null, check: null, ...overrides };
}

const idle: Pick<Session, "state"> = { state: "idle" };

/** Each action's answer, as `true` or the reason it's withheld. */
function answers(
  facts: WorkspaceFacts,
  session?: Pick<Session, "state">,
): Record<WorkspaceAction, true | WorkspaceRefusal> {
  const all = workspaceActions(facts, session);
  return Object.fromEntries(
    workspaceAction.options.map((action) => {
      const answer = all[action];
      return [action, answer.allowed ? true : answer.reason];
    }),
  ) as Record<WorkspaceAction, true | WorkspaceRefusal>;
}

describe("the state table", () => {
  test("busy means work is in progress, not that the Workspace waits on the person", () => {
    const busy = workspaceState.options.filter((state) => workspaceStateFacts[state].busy);
    expect(busy).toEqual(["creating", "setting-up", "landing", "closing"]);
  });

  test("a Workspace has ended once it is closed or couldn't start", () => {
    const ended = workspaceState.options.filter((state) => workspaceStateFacts[state].ended);
    expect(ended).toEqual(["closed", "failed"]);
  });

  test("a restart settles every busy state and leaves the rest as they are", () => {
    expect(
      Object.fromEntries(
        workspaceState.options.map((s) => [s, workspaceStateFacts[s].afterRestart]),
      ),
    ).toEqual({
      creating: "failed",
      "setting-up": "setup-failed",
      "setup-failed": "setup-failed",
      open: "open",
      landing: "open",
      closing: "close-failed",
      "close-failed": "close-failed",
      closed: "closed",
      failed: "failed",
    });
    for (const state of workspaceState.options) {
      expect(workspaceStateFacts[workspaceStateFacts[state].afterRestart].busy).toBe(false);
    }
  });
});

describe("what each state allows, with an idle agent and no Check", () => {
  test.each<[WorkspaceState, Record<WorkspaceAction, true | WorkspaceRefusal>]>([
    [
      "creating",
      {
        changes: "in-progress",
        sendNotes: "in-progress",
        runCheck: "in-progress",
        stopCheck: "in-progress",
        sendCheck: "in-progress",
        land: "in-progress",
        close: "in-progress",
        retrySetup: "in-progress",
        startAnyway: "in-progress",
        runSetup: "in-progress",
        stage: "in-progress",
        save: "in-progress",
        commit: "in-progress",
        startSession: "in-progress",
      },
    ],
    [
      "setting-up",
      {
        changes: "in-progress",
        sendNotes: "in-progress",
        runCheck: "in-progress",
        stopCheck: "in-progress",
        sendCheck: "in-progress",
        land: "in-progress",
        close: true,
        retrySetup: "in-progress",
        startAnyway: "in-progress",
        runSetup: "in-progress",
        stage: "in-progress",
        save: "in-progress",
        commit: "in-progress",
        startSession: "in-progress",
      },
    ],
    [
      "setup-failed",
      {
        changes: true,
        sendNotes: "agent-not-started",
        runCheck: true,
        stopCheck: "not-ready",
        sendCheck: "agent-not-started",
        land: "not-ready",
        close: true,
        retrySetup: true,
        startAnyway: true,
        runSetup: "not-ready",
        stage: "not-ready",
        save: "not-ready",
        commit: "not-ready",
        startSession: "not-ready",
      },
    ],
    [
      "open",
      {
        changes: true,
        sendNotes: true,
        runCheck: true,
        stopCheck: "not-ready",
        sendCheck: "no-failed-check",
        land: true,
        close: true,
        retrySetup: "not-ready",
        startAnyway: "not-ready",
        runSetup: true,
        stage: true,
        save: true,
        commit: true,
        startSession: true,
      },
    ],
    [
      "landing",
      {
        changes: "in-progress",
        sendNotes: "in-progress",
        runCheck: "in-progress",
        stopCheck: "in-progress",
        sendCheck: "in-progress",
        land: "in-progress",
        close: "in-progress",
        retrySetup: "in-progress",
        startAnyway: "in-progress",
        runSetup: "in-progress",
        stage: "in-progress",
        save: "in-progress",
        commit: "in-progress",
        startSession: "in-progress",
      },
    ],
    [
      "closing",
      {
        changes: "in-progress",
        sendNotes: "in-progress",
        runCheck: "in-progress",
        stopCheck: "in-progress",
        sendCheck: "in-progress",
        land: "in-progress",
        close: "in-progress",
        retrySetup: "in-progress",
        startAnyway: "in-progress",
        runSetup: "in-progress",
        stage: "in-progress",
        save: "in-progress",
        commit: "in-progress",
        startSession: "in-progress",
      },
    ],
    [
      "close-failed",
      {
        changes: "not-ready",
        sendNotes: "not-ready",
        runCheck: "not-ready",
        stopCheck: "not-ready",
        sendCheck: "not-ready",
        land: "not-ready",
        close: true,
        retrySetup: "not-ready",
        startAnyway: "not-ready",
        runSetup: "not-ready",
        stage: "not-ready",
        save: "not-ready",
        commit: "not-ready",
        startSession: "not-ready",
      },
    ],
  ])("%s", (state, expected) => {
    expect(answers(workspace(state), idle)).toEqual(expected);
  });

  test.each<WorkspaceState>(["closed", "failed"])("%s refuses every action as ended", (state) => {
    for (const answer of Object.values(answers(workspace(state), idle))) {
      expect(answer).toBe("workspace-ended");
    }
  });
});

describe("an open Workspace, by its agent and its Check", () => {
  test.each(sessionState.options)("with the agent %s", (state) => {
    const busy = state === "working" || state === "needs-you";
    expect(answers(workspace("open"), { state }).land).toBe(busy ? "agent-working" : true);
  });

  test("land waits for a client to know the Session", () => {
    expect(answers(workspace("open")).land).toBe("agent-not-started");
  });

  test("setup runs on an open Workspace while its agent and its Check are idle", () => {
    expect(answers(workspace("open"), idle).runSetup).toBe(true);
    expect(answers(workspace("open", { sessionId: null })).runSetup).toBe(true);
    expect(answers(workspace("open"), { state: "working" }).runSetup).toBe("agent-working");
    expect(answers(workspace("open", { check: check("running") }), idle).runSetup).toBe(
      "check-running",
    );
    expect(answers(workspace("setting-up")).runSetup).toBe("in-progress");
    expect(answers(workspace("setup-failed")).runSetup).toBe("not-ready");
  });

  test("a Workspace with no Session lands, and starts a thread, but has no agent to send to", () => {
    const handMade = answers(workspace("open", { sessionId: null }));
    expect(handMade).toMatchObject({
      land: true,
      startSession: true,
      sendNotes: "agent-not-started",
      sendCheck: "agent-not-started",
    });
  });

  test("a running Check can be stopped, and holds back another Check and landing", () => {
    const running = answers(workspace("open", { check: check("running") }), idle);
    expect(running.stopCheck).toBe(true);
    expect(running.runCheck).toBe("check-running");
    expect(running.land).toBe("check-running");
    expect(running.sendCheck).toBe("no-failed-check");
  });

  test.each<CommandRun["state"]>(["failed", "stopped"])(
    "a %s Check can be sent to the agent",
    (state) => {
      expect(answers(workspace("open", { check: check(state) }), idle).sendCheck).toBe(true);
    },
  );

  test("a passed Check has nothing to send", () => {
    expect(answers(workspace("open", { check: check("passed") }), idle).sendCheck).toBe(
      "no-failed-check",
    );
  });
});

/** A Session of Workspace `w`, or of another. */
const threadOf = (id: string, state: Session["state"], workspaceId = "w") => ({
  id,
  state,
  workspaceId,
});

describe("the Session a Workspace shows", () => {
  const ws = { id: "w", sessionId: "current" };

  test("is its current Session while none works", () => {
    const shown = workspaceSession(ws, [threadOf("older", "idle"), threadOf("current", "idle")]);
    expect(shown?.id).toBe("current");
  });

  test.each<Session["state"]>(["working", "needs-you"])("is the one that is %s", (state) => {
    const shown = workspaceSession(ws, [threadOf("older", state), threadOf("current", "idle")]);
    expect(shown?.id).toBe("older");
  });

  test("never another Workspace's working Session", () => {
    const shown = workspaceSession(ws, [
      threadOf("elsewhere", "working", "other"),
      threadOf("current", "interrupted"),
    ]);
    expect(shown?.id).toBe("current");
  });

  test("is unknown until the client has its Sessions", () => {
    expect(workspaceSession(ws, [])).toBeUndefined();
  });
});

const everyCheck = [null, ...(["running", "passed", "failed", "stopped"] as const).map(check)];
const everySession = [undefined, ...sessionState.options.map((state) => ({ state }))];

/** Every combination of a state, its last Check and its Session. */
function everyCase(states: readonly WorkspaceState[]) {
  return states.flatMap((state) =>
    everyCheck.flatMap((run) =>
      everySession.map((session) => ({
        state,
        all: workspaceActions(workspace(state, { check: run }), session),
      })),
    ),
  );
}

test("every state, agent and Check gives an answer for every action", () => {
  for (const { all } of everyCase(workspaceState.options)) {
    expect(Object.keys(all).toSorted()).toEqual(workspaceAction.options.toSorted());
  }
});

test("a busy Workspace allows nothing but closing while setup runs", () => {
  const busy = workspaceState.options.filter((state) => workspaceStateFacts[state].busy);
  for (const { state, all } of everyCase(busy)) {
    const allowed = workspaceAction.options.filter((action) => all[action].allowed);
    expect({ state, allowed }).toEqual({
      state,
      allowed: state === "setting-up" ? ["close"] : [],
    });
  }
});
