// What a Page or a message says about a picture or a file it can't show.

import { t } from "@loom/language";
import type { SendingTrouble } from "./sending.ts";

/** Stands in its place, so that the person knows what is gone. */
export const missingWords = (name: string): string => t("attachments.missing", { name });

/** It is on another device, or this one has no connection. */
export const unsentWords = (): string => t("attachments.unsent");

/** It won't be sent by itself. */
export const failedWords = (trouble: SendingTrouble): string => t(`attachments.${trouble}`);
