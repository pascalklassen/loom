// Settings → Devices → "Start Loom when I sign in": only in the desktop app. The system
// keeps the switch, and the person can change it there too, so it is read
// again whenever the window comes to the front.

import { t } from "@loom/language";
import { Switch } from "@loom/ui/components/switch";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { sayWithReason } from "../failure.ts";
import { host } from "../host.ts";

const queryKey = ["host", "startAtSignIn"];

export function StartAtSignIn() {
  const queryClient = useQueryClient();
  const starts = useQuery({
    queryKey,
    queryFn: () => host.startAtSignIn!.read(),
    enabled: host.startAtSignIn !== undefined,
    staleTime: 0,
    refetchOnWindowFocus: "always",
  }).data;
  const change = useMutation({
    mutationFn: (on: boolean) => host.startAtSignIn!.set(on),
    onSuccess: (on) => queryClient.setQueryData(queryKey, on),
    onError: (error) => sayWithReason(t("settings.devices.startAtSignInFailed"), error),
  });
  if (starts === undefined || starts === null) return null;
  return (
    <div className="flex flex-col gap-2">
      <Switch
        className="self-start"
        checked={change.isPending ? change.variables : starts}
        onCheckedChange={(on) => change.mutate(on)}
      >
        <span className="font-medium">{t("settings.devices.startAtSignIn")}</span>
      </Switch>
      <p className="text-2xs text-muted-foreground">{t("settings.devices.startsInTray")}</p>
    </div>
  );
}
