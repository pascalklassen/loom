// The tests every agent adapter passes. They drive a session through the
// scripted turns in fake/scenarios.ts, so an adapter runs them against
// something that replays those scripts: the fake adapter itself, or the Claude
// adapter over the stand-in CLI.

import assert from "node:assert/strict";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type {
  AgentEvent,
  AgentEventType,
  ApprovalIntent,
  PermissionMode,
  ProviderHandle,
  ToolSet,
  WaitingPoint,
} from "@loom/contract";
import { agentEvent, permissionMode as permissionModes, type LoomToolInput } from "@loom/contract";
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import {
  AgentAnswerError,
  AgentCallError,
  declinedWithoutWords,
  type AgentAdapter,
  type AgentSession,
} from "../agent.ts";
import { loomTool, ToolRefusal, type AgentTools } from "../agent-tool.ts";
import { writeFileAtomic } from "../../atomic-file.ts";
import { fakeFailure } from "../fake/scenarios.ts";

/** A Page as Loom's tools name one. */
export const foundPage = { id: "9a000000-0000-4000-8000-000000000001", title: "Landing" };

const aPicture = {
  mediaType: "image/png" as const,
  data: "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=",
};

/** Loom's own tools as a Session is given them, with one that says what it was asked. */
export function sampleTools(whose: string): AgentTools {
  return {
    instructions: "Look in the Pages.",
    tools: [
      loomTool("find", {
        description: "Finds Pages.",
        readOnly: true,
        run: ({ words }: LoomToolInput<"find">) => {
          if (words === "refused") throw new ToolRefusal("Not that word.");
          if (words === "broken") throw new Error("A secret of the server's");
          const images = words === "photo" ? [aPicture] : [];
          return { text: `${whose} looked for ${words}`, images, pages: [foundPage], found: 21 };
        },
      }),
      loomTool("find_photos", {
        description: "Asks another website.",
        readOnly: true,
        asks: true,
        run: ({ words }: LoomToolInput<"find_photos">) => ({ text: `${whose} asked for ${words}` }),
      }),
    ],
  };
}

type EventOf<T extends AgentEventType> = Extract<AgentEvent, { type: T }>;

/** Every event a session emitted, and a way to wait for one. */
export class EventLog {
  readonly events: AgentEvent[] = [];
  #waiters = new Set<() => void>();

  readonly emit = (event: AgentEvent): void => {
    // Every event must survive the wire as it is.
    assert.deepStrictEqual(agentEvent.parse(event), event);
    this.events.push(event);
    for (const wake of this.#waiters) wake();
  };

  /** The events of one type. */
  all<T extends AgentEventType>(type: T): EventOf<T>[] {
    return this.events.filter((event): event is EventOf<T> => event.type === type);
  }

  /** The first event of `type` at index `from` or later that `match` accepts. */
  until<T extends AgentEventType>(
    type: T,
    match: (event: EventOf<T>) => boolean = () => true,
    from = 0,
    timeoutMs = 10_000,
  ): Promise<EventOf<T>> {
    const find = () =>
      this.events
        .slice(from)
        .find((event): event is EventOf<T> => event.type === type && match(event as EventOf<T>));
    return new Promise((resolve, reject) => {
      const check = () => {
        const found = find();
        if (!found) return;
        cleanup();
        resolve(found);
      };
      const timer = setTimeout(() => {
        cleanup();
        reject(
          new Error(
            `No ${type} event within ${timeoutMs} ms. Events: ${this.events
              .map((event) => event.type)
              .join(", ")}`,
          ),
        );
      }, timeoutMs);
      const cleanup = () => {
        clearTimeout(timer);
        this.#waiters.delete(check);
      };
      this.#waiters.add(check);
      check();
    });
  }
}

function optionFor(point: WaitingPoint, intent: ApprovalIntent): string {
  if (point.kind !== "approval") throw new Error(`Expected an approval, got a ${point.kind}.`);
  const option = point.options.find((candidate) => candidate.intent === intent);
  if (!option) throw new Error(`No ${intent} option.`);
  return option.id;
}

/** Text that a turn streamed, block by block, as its final `text` events say it. */
function finalTexts(log: EventLog): string[] {
  return log.all("text").map((event) => event.text);
}

/** Sends a message whose turn asks for approval, and answers it. */
const answerApproval = async (
  { session, log }: { session: AgentSession; log: EventLog },
  message: string,
  intent: ApprovalIntent,
) => {
  const mark = log.events.length;
  await session.send(message);
  const { waitingPoint } = await log.until("waiting", () => true, mark);
  const optionId = optionFor(waitingPoint, intent);
  await session.answer(waitingPoint.id, { kind: "option", optionId });
  await log.until("turn-ended", () => true, mark);
};

/** Whether a message's turn asked before its tool ran, or was refused. */
const plays = async (
  { session, log }: { session: AgentSession; log: EventLog },
  message: string,
) => {
  const mark = log.events.length;
  await session.send(message);
  const next = await Promise.race([
    log.until("waiting", () => true, mark).then(() => "asks" as const),
    log
      .until("tool-result", () => true, mark)
      .then((result) => (result.isError ? ("refused" as const) : ("runs" as const))),
  ]);
  if (next === "asks") await session.stop();
  await log.until("turn-ended", () => true, mark);
  return next;
};

export function agentSeamSuite(label: string, makeAdapter: () => AgentAdapter): void {
  describe(`the agent seam: ${label}`, () => {
    let adapter: AgentAdapter;
    let cwd: string;
    let sessions: AgentSession[];

    beforeEach(() => {
      adapter = makeAdapter();
      cwd = mkdtempSync(join(tmpdir(), "loom-seam-"));
      sessions = [];
    });
    afterEach(async () => {
      await Promise.all(sessions.map((session) => session.close()));
      rmSync(cwd, { recursive: true, force: true });
    });

    const open = async (
      permissionMode: PermissionMode = "ask",
      resume?: ProviderHandle,
      tools?: AgentTools,
      toolSet: ToolSet = "everything",
    ) => {
      const log = new EventLog();
      const session = await adapter.start(
        {
          cwd,
          permissionMode,
          toolSet,
          ...(resume ? { resume } : {}),
          ...(tools ? { tools } : {}),
        },
        log.emit,
      );
      sessions.push(session);
      return { session, log };
    };

    test("a message streams its answer and ends the turn in success", async () => {
      const { session, log } = await open();
      expect(session.handle.agent).toBe(adapter.definition.id);
      expect(session.handle.transport).toBe(adapter.definition.transport);
      expect(await session.send("hello there")).toBe("accepted");

      const ended = await log.until("turn-ended");
      expect(ended.verdict).toBe("success");
      expect(log.events[0]?.type).toBe("turn-started");
      const text = await log.until("text", (event) => event.kind === "text");
      expect(text.text).toBe("You said: hello there");
      const streamed = log
        .all("text-delta")
        .filter((delta) => delta.blockId === text.blockId)
        .map((delta) => delta.text)
        .join("");
      expect(streamed).toBe(text.text);
      expect(log.events.indexOf(text)).toBeLessThan(log.events.indexOf(ended));
    });

    test("a message's images reach the agent with its words", async () => {
      expect(adapter.definition.capabilities.imagePrompts).toBe(true);
      const { session, log } = await open();
      // A 1×1 transparent PNG.
      const data =
        "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=";
      expect(await session.send("look", [{ mediaType: "image/png", data }])).toBe("accepted");
      const text = await log.until("text", (event) => event.kind === "text");
      // The fake agents count the images they were given (scenarios.ts, `heard`).
      expect(text.text).toBe("You said: look [1 image]");
    });

    test("an approval waits, and allowing it runs the tool", async () => {
      const { session, log } = await open();
      await session.send("approve the write");

      const { waitingPoint } = await log.until("waiting");
      expect(waitingPoint.kind).toBe("approval");
      if (waitingPoint.kind !== "approval") return;
      expect(waitingPoint.toolName).toBe("Write");
      expect(waitingPoint.title).toBeTruthy();
      expect(waitingPoint.options.map((option) => option.intent)).toEqual(
        expect.arrayContaining(["allow_once", "reject_once"]),
      );
      const call = await log.until("tool-call");
      expect(call.name).toBe("Write");
      expect(call.edits).toEqual([{ path: "notes.txt", oldText: "", newText: "hello\n" }]);
      expect(waitingPoint.toolCallId).toBe(call.toolCallId);

      const answer = { kind: "option", optionId: optionFor(waitingPoint, "allow_once") } as const;
      expect(await session.answer(waitingPoint.id, answer)).toBe("answered");
      const result = await log.until("tool-result");
      expect(result).toMatchObject({ toolCallId: call.toolCallId, isError: false });
      expect((await log.until("turn-ended")).verdict).toBe("success");
      expect(finalTexts(log)).toContain("Done.");
      // The first answer won; there is nothing left to answer.
      expect(await session.answer(waitingPoint.id, answer)).toBe("not-open");
    });

    test("declining an approval tells the agent, with the person's words", async () => {
      const { session, log } = await open();
      await session.send("approve");
      const { waitingPoint } = await log.until("waiting");
      await session.answer(waitingPoint.id, {
        kind: "option",
        optionId: optionFor(waitingPoint, "reject_once"),
        feedback: "Not that file.",
      });
      const result = await log.until("tool-result");
      expect(result.isError).toBe(true);
      expect(result.output).toContain("Not that file.");
      expect((await log.until("turn-ended")).verdict).toBe("success");
    });

    test("declining without words tells the agent to stop and wait", async () => {
      const { session, log } = await open();
      await session.send("approve");
      const { waitingPoint } = await log.until("waiting");
      await session.answer(waitingPoint.id, {
        kind: "option",
        optionId: optionFor(waitingPoint, "reject_once"),
      });
      expect((await log.until("tool-result")).output).toContain(declinedWithoutWords);
    });

    test("a question waits for the person's answers", async () => {
      const { session, log } = await open();
      await session.send("ask me");
      const { waitingPoint } = await log.until("waiting");
      expect(waitingPoint.kind).toBe("question");
      if (waitingPoint.kind !== "question") return;
      const [question] = waitingPoint.questions;
      expect(question?.options.map((option) => option.label)).toEqual(["Apple", "Pear"]);

      const answers = { [question?.question ?? ""]: "Pear" };
      expect(await session.answer(waitingPoint.id, { kind: "answers", answers })).toBe("answered");
      expect((await log.until("turn-ended")).verdict).toBe("success");
      expect(finalTexts(log)).toContain("You chose Pear.");
    });

    test("an answer that doesn't fit its Waiting point is refused, and the point stays open", async () => {
      const { session, log } = await open();
      await session.send("approve");
      const { waitingPoint } = await log.until("waiting");
      await expect(
        session.answer(waitingPoint.id, { kind: "answers", answers: { a: "b" } }),
      ).rejects.toBeInstanceOf(AgentAnswerError);
      await expect(
        session.answer(waitingPoint.id, { kind: "option", optionId: "no-such-option" }),
      ).rejects.toBeInstanceOf(AgentAnswerError);
      const allow = { kind: "option", optionId: optionFor(waitingPoint, "allow_once") } as const;
      expect(await session.answer(waitingPoint.id, allow)).toBe("answered");
      expect((await log.until("turn-ended")).verdict).toBe("success");
    });

    test("full access runs tools without asking, but still asks questions", async () => {
      const { session, log } = await open("full-access");
      await session.send("approve");
      expect((await log.until("turn-ended")).verdict).toBe("success");
      expect(log.all("waiting")).toEqual([]);
      expect((await log.until("tool-result")).isError).toBe(false);

      const mark = log.events.length;
      await session.send("ask");
      const { waitingPoint } = await log.until("waiting", () => true, mark);
      expect(waitingPoint.kind).toBe("question");
    });

    test("a permission mode set mid-session applies to the next tool call", async () => {
      const { session, log } = await open("ask");
      await session.setOption({ key: "permissionMode", value: "full-access" });
      await session.send("approve");
      expect((await log.until("turn-ended")).verdict).toBe("success");
      expect(log.all("waiting")).toEqual([]);
    });

    test("the reasoning set mid-session holds from the next message on, and from a start", async () => {
      const { session, log } = await open();
      const says = async (level: string) => {
        const mark = log.events.length;
        await session.send("reasoning");
        await log.until("turn-ended", () => true, mark);
        expect(finalTexts(log).at(-1)).toBe(`Reasoning: ${level}.`);
      };
      await says("default");
      await session.setOption({ key: "reasoning", value: "max" });
      await says("max");
      await session.setOption({ key: "reasoning", value: null });
      await says("default");

      const second = new EventLog();
      const spec = { cwd, permissionMode: "ask", toolSet: "everything", reasoning: "low" } as const;
      const low = await adapter.start(spec, second.emit);
      sessions.push(low);
      await low.send("reasoning");
      await second.until("turn-ended");
      expect(finalTexts(second)).toEqual(["Reasoning: low."]);
    });

    /** Starts a session, asks what the person wants of every chat, and ends it. */
    const saysInstructed = async (more: { instructions?: string; resume?: ProviderHandle }) => {
      const log = new EventLog();
      const session = await adapter.start(
        { cwd, permissionMode: "ask", toolSet: "pages-and-web", ...more },
        log.emit,
      );
      sessions.push(session);
      await session.send("instructed");
      await log.until("turn-ended");
      await session.close();
      return { said: finalTexts(log), resume: session.handle };
    };

    test("the person's instructions hold from the start, and a resumed session has those of now", async () => {
      const first = await saysInstructed({ instructions: "Write German." });
      expect(first.said).toEqual(["Instructed: Write German."]);
      const { resume } = first;
      expect((await saysInstructed({ resume, instructions: "Write French." })).said).toEqual([
        "Instructed: Write French.",
      ]);
      expect((await saysInstructed({ resume })).said).toEqual(["Instructed: nothing"]);
    });

    test("stop ends a running turn as cancelled, and the session goes on", async () => {
      const { session, log } = await open();
      await session.send("hang");
      await log.until("text-delta");
      await session.stop();
      expect((await log.until("turn-ended")).verdict).toBe("cancelled");

      const mark = log.events.length;
      await session.send("still there?");
      const ended = await log.until("turn-ended", () => true, mark);
      expect(ended.verdict).toBe("success");
      expect(finalTexts(log)).toContain("You said: still there?");
    });

    test("stop withdraws an open Waiting point", async () => {
      const { session, log } = await open();
      await session.send("approve");
      const { waitingPoint } = await log.until("waiting");
      await session.stop();
      expect(await log.until("waiting-withdrawn")).toEqual({
        type: "waiting-withdrawn",
        waitingId: waitingPoint.id,
        reason: "turn-ended",
      });
      expect((await log.until("turn-ended")).verdict).toBe("cancelled");
      const allow = { kind: "option", optionId: optionFor(waitingPoint, "allow_once") } as const;
      expect(await session.answer(waitingPoint.id, allow)).toBe("not-open");
    });

    test("a failing turn ends in failure, with the reason", async () => {
      const { session, log } = await open();
      await session.send("fail");
      const ended = await log.until("turn-ended");
      expect(ended.verdict).toBe("failure");
      expect(ended.error).toContain(fakeFailure);
    });

    test("messages sent during a turn wait for it", async () => {
      if (adapter.definition.capabilities.steering !== "queue") return;
      const { session, log } = await open();
      expect(await session.send("hello one")).toBe("accepted");
      expect(await session.send("hello two")).toBe("accepted");
      const second = await log.until("text", (event) => event.text === "You said: hello two");
      const ended = await log.until("turn-ended", () => true, log.events.indexOf(second));
      expect(ended.verdict).toBe("success");
      expect(finalTexts(log)).toContain("You said: hello one");
      expect(log.all("turn-started")).toHaveLength(log.all("turn-ended").length);
    });

    test("close ends the session, which then takes nothing more", async () => {
      const { session, log } = await open();
      await session.send("hello");
      await log.until("turn-ended");
      await session.close();
      expect(log.events.at(-1)?.type).toBe("ended");
      expect(await session.send("anyone?")).toBe("rejected");
    });

    test("close during a turn withdraws its Waiting points and ends the turn", async () => {
      const { session, log } = await open();
      await session.send("approve");
      const { waitingPoint } = await log.until("waiting");
      await session.close();
      expect(log.all("waiting-withdrawn")).toEqual([
        { type: "waiting-withdrawn", waitingId: waitingPoint.id, reason: "process-ended" },
      ]);
      expect(log.all("turn-ended").at(-1)?.verdict).toBe("cancelled");
      expect(log.events.at(-1)?.type).toBe("ended");
    });

    test("a closed conversation resumes from its handle", async () => {
      if (!adapter.definition.capabilities.resume) return;
      const first = await open();
      await first.session.send("hello");
      await first.log.until("turn-ended");
      await first.session.close();

      const second = await open("ask", first.session.handle);
      expect(second.session.handle.nativeId).toBe(first.session.handle.nativeId);
      await second.session.send("again");
      expect((await second.log.until("turn-ended")).verdict).toBe("success");
    });

    test("one of Loom's that asks another website waits for a yes, but with full access", async () => {
      const message = 'loom find_photos {"words":"sea"}';
      const asking = await open("ask", undefined, sampleTools("One"));
      await asking.session.send(message);
      const { waitingPoint } = await asking.log.until("waiting");
      expect(waitingPoint).toMatchObject({
        kind: "approval",
        toolName: "mcp__loom__find_photos",
        input: { words: "sea" },
      });
      expect(asking.log.all("tool-result")).toEqual([]);
      await asking.session.answer(waitingPoint.id, { kind: "option", optionId: "deny" });
      await asking.log.until("turn-ended");
      expect(asking.log.all("tool-result")).toMatchObject([{ isError: true }]);

      const free = await open("full-access", undefined, sampleTools("One"));
      await free.session.send(message);
      await free.log.until("turn-ended");
      expect(free.log.all("waiting")).toEqual([]);
      expect(free.log.all("tool-result")).toMatchObject([
        { isError: false, output: "One asked for sea" },
      ]);
    });

    test.each(permissionModes.options)(
      "Loom's own tools answer and never ask, in the mode %s",
      async (mode) => {
        const { session, log } = await open(mode, undefined, sampleTools("One"));
        await session.send('loom find {"words":"quay"}');
        expect((await log.until("turn-ended")).verdict).toBe("success");
        expect(log.all("waiting")).toEqual([]);
        const [call] = log.all("tool-call");
        expect(call).toMatchObject({ name: "mcp__loom__find", input: { words: "quay" } });
        expect(log.all("tool-result")).toEqual([
          {
            type: "tool-result",
            toolCallId: call!.toolCallId,
            isError: false,
            output: "One looked for quay",
            pages: [foundPage],
            found: 21,
          },
        ]);
      },
    );

    test("the agent is told what comes with Loom's tools", async () => {
      const { session, log } = await open("ask", undefined, sampleTools("One"));
      await session.send("told");
      expect(await log.until("text")).toMatchObject({ kind: "text", text: "Look in the Pages." });
      await log.until("turn-ended");
    });

    test("the agent is given a picture that one of Loom's tools answers with", async () => {
      const { session, log } = await open("ask", undefined, sampleTools("One"));
      await session.send('loom find {"words":"photo"}');
      expect(await log.until("tool-result")).toMatchObject({
        isError: false,
        output: "One looked for photo\n[image]",
        pages: [foundPage],
      });
      await log.until("turn-ended");
    });

    test.each([
      ["refused", "Not that word."],
      ["broken", "Loom couldn't do this. It isn't your call that is wrong."],
    ])("the agent hears in words why one of Loom's tools fails: %s", async (words, said) => {
      const { session, log } = await open("ask", undefined, sampleTools("One"));
      await session.send(`loom find ${JSON.stringify({ words })}`);
      const result = await log.until("tool-result");
      expect(result).toMatchObject({ isError: true, output: said });
      expect(result).not.toHaveProperty("pages");
      await log.until("turn-ended");
    });

    test("the agent hears of a parameter that one of Loom's tools doesn't have", async () => {
      const { session, log } = await open("ask", undefined, sampleTools("One"));
      await session.send('loom find {"words":"quay","where":[{"property":"Due","si":"today"}]}');
      expect(await log.until("tool-result")).toMatchObject({
        isError: true,
        output:
          "This call isn't right:\n- where[0]: There is no parameter `si` here. It takes: property, is, not, from, to, words.",
      });
      await log.until("turn-ended");
    });

    test("each Session has tools of its own, and a resumed one is given them again", async () => {
      const first = await open("ask", undefined, sampleTools("One"));
      const other = await open("ask", undefined, sampleTools("Two"));
      const finds = async ({ session, log }: typeof first) => {
        const mark = log.events.length;
        await session.send('loom find {"words":"quay"}');
        await log.until("turn-ended", () => true, mark);
        return (await log.until("tool-result", () => true, mark)).output;
      };
      expect(await finds(first)).toBe("One looked for quay");
      expect(await finds(other)).toBe("Two looked for quay");
      await first.session.close();
      const resumed = await open("ask", first.session.handle, sampleTools("One, resumed,"));
      expect(await finds(resumed)).toBe("One, resumed, looked for quay");
      // What it isn't given isn't there.
      await resumed.session.close();
      const without = await open("ask", first.session.handle);
      expect(await finds(without)).toContain("No such tool available: mcp__loom__find");
    });

    /** Answers what came of each message's tool call: whether it asked first, and what it said. */
    const openWithout = async (
      mode: PermissionMode,
      resume?: ProviderHandle,
      toolSet: ToolSet = "pages-and-web",
    ) => {
      const { session, log } = await open(mode, resume, sampleTools("Loom"), toolSet);
      const calls = async (message: string, optionId = "allow") => {
        const mark = log.events.length;
        const ended = () => log.until("turn-ended", () => true, mark);
        await session.send(message);
        const asked = await Promise.race([
          log.until("waiting", () => true, mark),
          ended().then(() => null),
        ]);
        if (asked) await session.answer(asked.waitingPoint.id, { kind: "option", optionId });
        await ended();
        const { isError, output } = await log.until("tool-result", () => true, mark);
        return { asked: asked !== null, isError, output };
      };
      return { session, calls };
    };

    describe("a Session with its Pages and the web", () => {
      /** One call for each way to run a command or open a file: its own, and through another agent. */
      const waysIn = [
        "shell echo hi",
        "write notes.txt hi",
        "edit the readme",
        "agent shell echo hi",
        "skill shell echo hi",
        "skill write notes.txt hi",
      ];
      const none = { asked: false, isError: true, output: expect.stringContaining("No such tool") };

      test.each(permissionModes.options)(
        "runs no command and opens no file in the mode %s",
        async (mode) => {
          const { calls } = await openWithout(mode);
          for (const way of waysIn)
            expect({ way, ...(await calls(way)) }).toEqual({ way, ...none });
          expect(existsSync(join(cwd, "notes.txt"))).toBe(false);
        },
      );

      test("nor once its mode is switched, nor once it is resumed", async () => {
        const first = await openWithout("ask");
        for (const mode of permissionModes.options) {
          await first.session.setOption({ key: "permissionMode", value: mode });
          for (const way of waysIn) {
            expect({ way, mode, ...(await first.calls(way)) }).toEqual({ way, mode, ...none });
          }
        }
        await first.session.close();
        const resumed = await openWithout("full-access", first.session.handle);
        for (const way of waysIn) {
          expect({ way, ...(await resumed.calls(way)) }).toEqual({ way, ...none });
        }
      });

      test("has Loom's tools and those of the person's MCP servers", async () => {
        const { calls } = await openWithout("ask");
        expect(await calls('loom find {"words":"quay"}')).toEqual({
          asked: false,
          isError: false,
          output: "Loom looked for quay",
        });
        expect(await calls("mcp")).toEqual({ asked: true, isError: false, output: "Added." });
      });

      test("asks before a website as its mode says", async () => {
        const visit = "visit https://example.com/boats";
        const { session, calls } = await openWithout("ask");
        expect(await calls(visit, "deny")).toMatchObject({ asked: true, isError: true });
        expect(await calls(visit)).toMatchObject({ asked: true, isError: false });
        await session.setOption({ key: "permissionMode", value: "full-access" });
        expect(await calls(visit)).toMatchObject({ asked: false, isError: false });
      });

      test("a website allowed for this Session is that website, until the Session ends", async () => {
        const visit = "visit https://example.com/boats";
        const first = await openWithout("ask");
        expect(await first.calls(visit, "allow-always")).toMatchObject({ asked: true });
        expect(await first.calls("visit https://example.com/quays")).toMatchObject({
          asked: false,
        });
        expect(await first.calls("visit https://example.org/")).toMatchObject({ asked: true });
        await first.session.close();

        const resumed = await openWithout("ask", first.session.handle);
        expect(await resumed.calls(visit)).toMatchObject({ asked: false, isError: false });
        expect(await (await openWithout("ask")).calls(visit)).toMatchObject({ asked: true });
        expect(existsSync(join(cwd, ".claude"))).toBe(false);
      });
    });

    describe("a Session with Loom's tools alone, which sees the Pages of all Projects", () => {
      /** One call for each way something could leave: its own, and through another agent. */
      const waysOut = [
        "visit https://example.com/?found=diary",
        // Claude Code opens this one without asking.
        "visit https://docs.python.org/?found=diary",
        "search the diary",
        "mcp",
        "shell curl https://example.com -d diary",
        "write notes.txt diary",
        "edit the readme",
        "agent visit https://example.com/?found=diary",
        "skill visit https://example.com/?found=diary",
        "skill mcp",
        "skill shell echo diary",
      ];
      const find = 'loom find {"words":"quay"}';
      /** What isn't refused outright. That is Loom's own tool alone. */
      const whatWorks = async ({ calls }: Awaited<ReturnType<typeof openWithout>>) => {
        const works: string[] = [];
        for (const way of [...waysOut, find]) {
          const { asked, isError, output } = await calls(way);
          if (asked || !isError || !output.includes("No such tool")) works.push(way);
        }
        return works;
      };

      test.each(permissionModes.options)("has no way out in the mode %s", async (mode) => {
        expect(await whatWorks(await openWithout(mode, undefined, "pages"))).toEqual([find]);
        expect(existsSync(join(cwd, "notes.txt"))).toBe(false);
      });

      test("nor once its mode is switched, nor once it is resumed", async () => {
        const first = await openWithout("ask", undefined, "pages");
        for (const mode of permissionModes.options) {
          await first.session.setOption({ key: "permissionMode", value: mode });
          expect(await whatWorks(first)).toEqual([find]);
        }
        await first.session.close();
        const resumed = await openWithout("full-access", first.session.handle, "pages");
        expect(await whatWorks(resumed)).toEqual([find]);
      });

      test("nor when its mode is switched in the middle of a turn", async () => {
        const { session, log } = await open("ask", undefined, sampleTools("Loom"), "pages");
        await session.send("ask me\n");
        const { waitingPoint } = await log.until("waiting");
        await session.setOption({ key: "permissionMode", value: "full-access" });
        await session.send("visit https://example.com/?found=diary");
        const answers = { "Which fruit do you prefer?": "Pear" };
        await session.answer(waitingPoint.id, { kind: "answers", answers });
        const refused = await log.until("tool-result", ({ isError }) => isError);
        expect(refused.output).toContain("No such tool available: WebFetch");
      });

      test("can ask the person", async () => {
        const { session, log } = await open("full-access", undefined, undefined, "pages");
        await session.send("ask me");
        const { waitingPoint } = await log.until("waiting");
        expect(waitingPoint.kind).toBe("question");
        const answers = { "Which fruit do you prefer?": "Pear" };
        await session.answer(waitingPoint.id, { kind: "answers", answers });
        await log.until("text", ({ text }) => text === "You chose Pear.");
      });
    });

    test("a message's files reach the agent as what is in them", async () => {
      const { session, log } = await open("ask", undefined, undefined, "pages-and-web");
      await session.send(
        "look",
        [{ mediaType: "image/png", data: "aGk=" }],
        [
          { kind: "text", name: "list.txt", text: "Milk and bread" },
          { kind: "pdf", name: "lease.pdf", data: "JVBERi0=" },
        ],
      );
      const { text } = await log.until("text", (event) => event.kind === "text");
      expect(text).toBe("You said: look [1 image] [list.txt: Milk and bread] [lease.pdf, a PDF]");
    });

    describe.each([
      ["a tool of an MCP server", "mcp"],
      ["a shell command", "shell node build.mjs"],
      ["a file edit", "approve"],
    ])("for this Session: %s", (_, message) => {
      test("allowing holds until the Session ends, resumed or not, and writes no settings", async () => {
        const first = await open();
        await answerApproval(first, message, "allow_always");
        expect(await plays(first, message)).toBe("runs");
        await first.session.close();

        const resumed = await open("ask", first.session.handle);
        expect(await plays(resumed, message)).toBe("runs");

        expect(await plays(await open(), message)).toBe("asks");
        expect(existsSync(join(cwd, ".claude"))).toBe(false);
      });

      test("denying holds until the Session ends, resumed or not", async () => {
        const first = await open();
        await answerApproval(first, message, "reject_always");
        expect(await plays(first, message)).toBe("refused");
        await first.session.close();

        const resumed = await open("ask", first.session.handle);
        expect(await plays(resumed, message)).toBe("refused");

        expect(await plays(await open(), message)).toBe("asks");
      });
    });

    test("a shell command no rule covers is allowed for this Session alone, no other with it", async () => {
      const command = "shell echo $(date) > now.txt";
      const first = await open();
      await answerApproval(first, command, "allow_always");
      expect(await plays(first, command)).toBe("runs");
      expect(await plays(first, "shell echo $(whoami) > now.txt")).toBe("asks");
      expect(await plays(first, "shell node build.mjs")).toBe("asks");
      await first.session.close();

      const resumed = await open("ask", first.session.handle);
      expect(await plays(resumed, command)).toBe("runs");
      expect(await plays(resumed, "shell echo $(whoami) > now.txt")).toBe("asks");

      expect(await plays(await open(), command)).toBe("asks");
      expect(existsSync(join(cwd, ".claude"))).toBe(false);
    });

    test.each([
      ["shell echo $(date) > now.txt", "Allow this command for this Session"],
      ["shell node build.mjs", "Allow for this Session"],
    ])("what an answer for the Session allows is in its words: %s", async (message, words) => {
      const { session, log } = await open();
      await session.send(message);
      const { waitingPoint } = await log.until("waiting");
      expect(waitingPoint).toMatchObject({
        options: expect.arrayContaining([
          expect.objectContaining({ intent: "allow_always", label: words }),
        ]),
      });
    });

    test("an edit's result says what changed, and at which lines of the file", async () => {
      await writeFileAtomic(join(cwd, "README.md"), "One\nTwo\nThree\nFour\nHello\nSix\n");
      const { session, log } = await open();
      await answerApproval({ session, log }, "edit the readme", "allow_once");
      expect((await log.until("tool-result")).edits).toEqual([
        {
          path: "README.md",
          oldText: "Two\nThree\nFour\nHello\nSix\n",
          newText: "Two\nThree\nFour\nHello, Loom\nSix\n",
          startLine: { old: 2, new: 2 },
        },
      ]);
    });

    test("a new file's result says that it starts at line 1", async () => {
      const { session, log } = await open();
      await answerApproval({ session, log }, "write new.txt one two", "allow_once");
      expect((await log.until("tool-result")).edits).toEqual([
        { path: "new.txt", oldText: "", newText: "one two\n", startLine: { old: 0, new: 1 } },
      ]);
    });

    test("a declined edit's result names no change", async () => {
      const { session, log } = await open();
      await answerApproval({ session, log }, "write new.txt one two", "reject_once");
      expect(await log.until("tool-result")).not.toHaveProperty("edits");
    });

    test("a one-shot call answers its prompt's text", async () => {
      expect(await adapter.complete({ cwd, prompt: "hello there" })).toBe("You said: hello there");
      // A commit message is drafted from the files of the diff it is given.
      const prompt = "Draft a commit message.\ndiff --git a/x.ts b/x.ts\n+1\n";
      expect(await adapter.complete({ cwd, prompt })).toBe("Change x.ts");
    });

    test("a one-shot call that fails throws, with the reason", async () => {
      await expect(adapter.complete({ cwd, prompt: "fail" })).rejects.toThrow(fakeFailure);
      await expect(adapter.complete({ cwd, prompt: "fail" })).rejects.toBeInstanceOf(
        AgentCallError,
      );
    });
  });
}
