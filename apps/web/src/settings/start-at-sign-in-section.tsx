// Settings → "Start Loom when I sign in": only in the desktop app. The system
// keeps the switch, and the person can change it there too, so it is read
// again whenever the window comes to the front.

import { toast } from "@loom/ui/components/sonner";
import { Switch } from "@loom/ui/components/switch";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { host } from "../host.ts";

const queryKey = ["host", "startAtSignIn"];

export function StartAtSignInSection() {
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
    onError: () => toast.error("Couldn't change whether Loom starts when you sign in"),
  });
  if (starts === undefined || starts === null) return null;
  return (
    <section className="flex flex-col gap-2">
      <label className="flex items-center gap-2 self-start text-row font-medium pointer-coarse:min-h-11">
        <Switch
          checked={change.isPending ? change.variables : starts}
          onCheckedChange={(on) => change.mutate(on)}
        />
        Start Loom when I sign in
      </label>
      <p className="text-2xs text-muted-foreground">
        On this computer, Loom then starts in the tray, without a window. If your system has no
        tray, the window opens.
      </p>
    </section>
  );
}
