// What adapters share about Waiting points: the options a tool approval
// offers, and the check that an answer fits the point it answers.

import type { ApprovalWaitingPoint, WaitingAnswer, WaitingPoint } from "@loom/contract";
import { inEnglish, t } from "@loom/language";
import { AgentAnswerError } from "./agent.ts";

export const approvalOptionIds = {
  allow: "allow",
  allowAlways: "allow-always",
  deny: "deny",
  denyAlways: "deny-always",
} as const;

/** The options a tool approval offers, one per intent. A window knows each by its name in English. */
export const approvalOptions: ApprovalWaitingPoint["options"] = [
  {
    id: approvalOptionIds.allow,
    label: inEnglish("chats.answer.options.allow"),
    intent: "allow_once",
  },
  {
    id: approvalOptionIds.allowAlways,
    label: inEnglish("chats.answer.options.allowAlways"),
    intent: "allow_always",
  },
  {
    id: approvalOptionIds.deny,
    label: inEnglish("chats.answer.options.deny"),
    intent: "reject_once",
  },
  {
    id: approvalOptionIds.denyAlways,
    label: inEnglish("chats.answer.options.denyAlways"),
    intent: "reject_always",
  },
];

/** What an approval offers when only the very command it shows can be allowed for the Session. */
export const commandApprovalOptions: ApprovalWaitingPoint["options"] = approvalOptions.map(
  (option) =>
    option.intent === "allow_always"
      ? { ...option, label: inEnglish("chats.answer.options.allowCommand") }
      : option,
);

/** What an approval offers when nothing beyond this one call can be allowed. */
export const onceApprovalOptions: ApprovalWaitingPoint["options"] = approvalOptions.filter(
  ({ intent }) => intent !== "allow_always",
);

/**
 * The chosen option of an approval, or the answers to a question. Throws
 * `AgentAnswerError` when the answer doesn't fit: an option the point doesn't
 * offer, answers to an approval, a question left unanswered.
 */
export function checkAnswer(
  point: WaitingPoint,
  answer: WaitingAnswer,
): ApprovalWaitingPoint["options"][number] | Record<string, string> {
  if (point.kind === "approval") {
    if (answer.kind !== "option")
      throw new AgentAnswerError(() => t("refused.chats.approvalTakesOption"));
    const option = point.options.find((candidate) => candidate.id === answer.optionId);
    if (!option)
      throw new AgentAnswerError(() => t("refused.chats.noOption", { option: answer.optionId }));
    return option;
  }
  if (answer.kind !== "answers")
    throw new AgentAnswerError(() => t("refused.chats.questionTakesAnswers"));
  for (const { question } of point.questions) {
    if (!answer.answers[question]?.trim()) {
      throw new AgentAnswerError(() => t("refused.chats.noAnswer", { question }));
    }
  }
  return answer.answers;
}
