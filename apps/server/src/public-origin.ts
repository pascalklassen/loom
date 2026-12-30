import { publicOriginFault } from "@loom/contract";
import { t } from "@loom/language";

/** Why `text` isn't a public origin, in the language that is spoken; null when it is one. */
export function originProblem(text: string): string | null {
  const fault = publicOriginFault(text);
  if (!fault) return null;
  return fault.is === "more"
    ? t("settings.wrongOrigin.more", { address: fault.address })
    : t(`settings.wrongOrigin.${fault.is}`);
}
