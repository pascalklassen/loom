// In an open Loom a reminder is a toast that stays until the person has seen it, in this
// window or another. It leads to its row, or with several to their Database.

import { t } from "@loom/language";
import type { Reminded } from "@loom/contract";
import { remindedInWords } from "@loom/databases";
import { toast } from "@loom/ui/components/sonner";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { useEffect, useEffectEvent, useRef } from "react";
import { useToday } from "../databases/database-query.ts";
import { orpc } from "../rpc/client.ts";
import { pageLink } from "../shell/links.ts";
import { remindersQuery } from "./reminders-query.ts";

const toastOf = ({ id }: Pick<Reminded, "id">) => `reminder:${id}`;

export function RemindersInLoom() {
  const { data: open } = useQuery(remindersQuery);
  const today = useToday();
  const navigate = useNavigate();
  const { mutate: seen } = useMutation(orpc.reminder.seen.mutationOptions());
  /** Those that show here. */
  const showing = useRef(new Set<string>());

  const show = useEffectEvent((reminded: Reminded) => {
    const { id, rows, database } = reminded;
    const { title, body } = remindedInWords(reminded, today!);
    const see = () => {
      showing.current.delete(id);
      seen({ id });
    };
    showing.current.add(id);
    toast(title, {
      id: toastOf(reminded),
      description: body,
      duration: Infinity,
      action: {
        label: t("reminders.open"),
        onClick: () => {
          see();
          void navigate(pageLink({ id: rows.length === 1 ? rows[0]!.id : database.id }));
        },
      },
      cancel: { label: t("reminders.dismiss"), onClick: see },
      // Swiped away. One that went by itself is none of the person's doing.
      onDismiss: () => {
        if (showing.current.has(id)) see();
      },
    });
  });
  useEffect(() => {
    if (!open || !today) return;
    const now = new Set(open.map(({ id }) => id));
    for (const id of showing.current) {
      if (now.has(id)) continue;
      showing.current.delete(id);
      toast.dismiss(toastOf({ id }));
    }
    for (const each of open) show(each);
  }, [open, today]);
  return null;
}
