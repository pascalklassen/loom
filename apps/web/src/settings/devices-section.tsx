// Settings → Devices (plan step 6.2, docs/decisions/loopback-security.md):
// the browsers signed in to this Loom, with Rename and Revoke, and a sign-in
// link for another device. Each can get notifications (plan step 6.9,
// docs/decisions/notifications.md): turned on in that browser, sent a test,
// or turned off from anywhere.

import { Button } from "@loom/ui/components/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@loom/ui/components/dialog";
import { Input } from "@loom/ui/components/input";
import { QrCode } from "@loom/ui/components/qr-code";
import { toast } from "@loom/ui/components/sonner";
import type { Device, SignInLink } from "@loom/contract";
import { useMutation } from "@tanstack/react-query";
import { Bell, Loader2, Pencil, Smartphone } from "lucide-react";
import { useEffect, useState } from "react";
import {
  pushSupport,
  subscribeThisBrowser,
  unsubscribeThisBrowser,
  type PushSupport,
} from "../install/push.ts";
import { client, orpc } from "../rpc/client.ts";
import { useDevices, useSelfDeviceId } from "./devices-query.ts";

export function DevicesSection() {
  const devices = useDevices();
  const selfId = useSelfDeviceId();
  return (
    <section aria-labelledby="devices-label" className="flex flex-col gap-2">
      <div className="flex items-center justify-between gap-4">
        <h2 id="devices-label" className="text-row font-medium">
          Devices
        </h2>
        <SignInLinkButton />
      </div>
      <p className="text-2xs text-muted-foreground">
        Browsers signed in to this Loom. Each stays signed in until you revoke it, or until it goes
        unused for 30 days.
      </p>
      {devices === undefined ? (
        <p aria-busy="true" className="text-row text-muted-foreground">
          Loading devices…
        </p>
      ) : devices.length === 0 ? (
        <p className="text-row text-muted-foreground">
          No browsers yet. The desktop window doesn't count as one.
        </p>
      ) : (
        <ul aria-labelledby="devices-label" className="flex flex-col divide-y rounded-lg border">
          {devices.map((device) => (
            <DeviceRow key={device.id} device={device} isSelf={device.id === selfId} />
          ))}
        </ul>
      )}
    </section>
  );
}

function DeviceRow({ device, isSelf }: { device: Device; isSelf: boolean }) {
  const [renaming, setRenaming] = useState(false);
  return (
    <li className="flex items-center gap-3 px-3 py-2">
      <div className="flex min-w-0 flex-1 flex-col">
        {renaming ? (
          <RenameForm device={device} onDone={() => setRenaming(false)} />
        ) : (
          <span className="flex items-center gap-2 text-row">
            <span className="truncate">{device.name}</span>
            {isSelf && <span className="text-2xs text-muted-foreground">This browser</span>}
          </span>
        )}
        <span className="text-2xs text-muted-foreground">
          Signed in {formatDay(device.signedInAt)} · last seen {formatAgo(device.lastSeenAt)}
          {device.lastSeenFrom ? ` from ${device.lastSeenFrom}` : ""}
        </span>
        <PushControls device={device} isSelf={isSelf} />
      </div>
      {!renaming && (
        <Button
          size="icon-sm"
          variant="ghost"
          aria-label={`Rename ${device.name}`}
          onClick={() => setRenaming(true)}
        >
          <Pencil />
        </Button>
      )}
      <RevokeButton device={device} isSelf={isSelf} />
    </li>
  );
}

const supportNote: Record<Exclude<PushSupport, "ok" | "desktop">, string> = {
  insecure: "Notifications need Loom's https address; this page is on http.",
  unsupported: "This browser can't get notifications from Loom.",
  blocked: "Notifications are blocked for this site in the browser's settings.",
};

/** Notifications for one Device: on or off, and a test. */
function PushControls({ device, isSelf }: { device: Device; isSelf: boolean }) {
  const support = isSelf ? pushSupport() : "ok";
  const turnOn = useMutation({
    mutationFn: async () => {
      const { publicKey } = await client.device.pushKey();
      return client.device.subscribePush(await subscribeThisBrowser(publicKey));
    },
    onError: (error) => toast.error(`Couldn't turn notifications on: ${error.message}`),
  });
  const turnOff = useMutation({
    mutationFn: async () => {
      if (isSelf) await unsubscribeThisBrowser();
      return client.device.unsubscribePush({ id: device.id });
    },
    onError: (error) => toast.error(`Couldn't turn notifications off: ${error.message}`),
  });
  const test = useMutation({
    ...orpc.device.testPush.mutationOptions(),
    onSuccess: ({ delivered }) =>
      delivered
        ? toast.success(`Test notification sent to ${device.name}`)
        : toast.error(`The push service didn't take the test for ${device.name}`),
    onError: (error) => toast.error(`Couldn't send the test: ${error.message}`),
  });

  if (device.push) {
    return (
      <div className="mt-1 flex flex-wrap items-center gap-2">
        <span className="flex items-center gap-1 text-2xs text-muted-foreground">
          <Bell className="size-3" />
          Notifications on
        </span>
        <Button
          size="xs"
          variant="outline"
          disabled={test.isPending}
          onClick={() => test.mutate({ id: device.id })}
        >
          {test.isPending ? "Sending…" : "Send a test"}
        </Button>
        <Button
          size="xs"
          variant="ghost"
          disabled={turnOff.isPending}
          onClick={() => turnOff.mutate()}
        >
          {turnOff.isPending ? "Turning off…" : "Turn off"}
        </Button>
      </div>
    );
  }
  // Only the browser itself can subscribe; other rows just say it's off.
  if (!isSelf) return null;
  if (support !== "ok" && support !== "desktop") {
    return <span className="mt-1 text-2xs text-muted-foreground">{supportNote[support]}</span>;
  }
  return (
    <div className="mt-1">
      <Button
        size="xs"
        variant="outline"
        disabled={turnOn.isPending}
        onClick={() => turnOn.mutate()}
      >
        <Bell />
        {turnOn.isPending ? "Turning on…" : "Get notifications here"}
      </Button>
    </div>
  );
}

function RenameForm({ device, onDone }: { device: Device; onDone: () => void }) {
  const [name, setName] = useState(device.name);
  const rename = useMutation({
    ...orpc.device.rename.mutationOptions(),
    onSuccess: onDone,
    onError: (error) => toast.error(`Couldn't rename the device: ${error.message}`),
  });
  const next = name.trim();
  return (
    <form
      className="flex items-center gap-2"
      onSubmit={(event) => {
        event.preventDefault();
        if (next === device.name) onDone();
        else rename.mutate({ id: device.id, name: next });
      }}
      onKeyDown={(event) => {
        if (event.key === "Escape") onDone();
      }}
    >
      <Input
        // oxlint-disable-next-line jsx-a11y/no-autofocus -- the person just asked to rename it
        autoFocus
        aria-label="Device name"
        maxLength={80}
        value={name}
        onChange={(event) => setName(event.target.value)}
      />
      <Button type="submit" size="sm" variant="outline" disabled={!next || rename.isPending}>
        Save
      </Button>
      <Button type="button" size="sm" variant="ghost" onClick={onDone}>
        Cancel
      </Button>
    </form>
  );
}

function RevokeButton({ device, isSelf }: { device: Device; isSelf: boolean }) {
  const [open, setOpen] = useState(false);
  const revoke = useMutation({
    ...orpc.device.revoke.mutationOptions(),
    onSuccess: () => {
      setOpen(false);
      // This browser has just signed itself out.
      if (isSelf) location.reload();
    },
    onError: (error) => toast.error(`Couldn't revoke the device: ${error.message}`),
  });
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button size="sm" variant="ghost">
          Revoke
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Revoke {device.name}?</DialogTitle>
          <DialogDescription>
            {isSelf
              ? "This browser is signed out at once. To come back, open a new sign-in link."
              : "It is signed out at once, and any page it has open stops updating. To sign it in again, open a new sign-in link on it."}
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <DialogClose asChild>
            <Button variant="outline">Keep it</Button>
          </DialogClose>
          <Button
            variant="destructive"
            disabled={revoke.isPending}
            onClick={() => revoke.mutate({ id: device.id })}
          >
            Revoke
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function SignInLinkButton() {
  const [open, setOpen] = useState(false);
  const link = useMutation(orpc.device.link.mutationOptions());
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (next) link.mutate(undefined);
        else link.reset();
      }}
    >
      <DialogTrigger asChild>
        <Button size="sm" variant="outline">
          <Smartphone />
          Open on another device
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Open on another device</DialogTitle>
          <DialogDescription>
            Scan the code with the other device, or send it the link. It signs one browser in.
          </DialogDescription>
        </DialogHeader>
        {link.data ? (
          <LinkView link={link.data} onRenew={() => link.mutate(undefined)} />
        ) : link.isError ? (
          <p className="text-row text-destructive">Couldn't make a link: {link.error.message}</p>
        ) : (
          <p aria-busy="true" className="flex items-center gap-2 text-row text-muted-foreground">
            <Loader2 className="animate-spin" />
            Making a link…
          </p>
        )}
      </DialogContent>
    </Dialog>
  );
}

function LinkView({ link, onRenew }: { link: SignInLink; onRenew: () => void }) {
  const expired = useExpired(link.expiresAt);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(link.url);
      toast.success("Link copied");
    } catch {
      toast.error("Couldn't copy the link");
    }
  };
  if (expired) {
    return (
      <div className="flex flex-col items-start gap-2">
        <p className="text-row text-muted-foreground">This link has expired.</p>
        <Button size="sm" onClick={onRenew}>
          Make a new link
        </Button>
      </div>
    );
  }
  return (
    <div className="flex flex-col items-center gap-3">
      <QrCode value={link.url} label="Sign-in link for another device" />
      <p className="w-full font-mono text-2xs break-all select-all">{link.url}</p>
      <p className="w-full text-2xs text-muted-foreground">
        Works once, until {formatTime(link.expiresAt)}. Making a new link cancels this one.
      </p>
      <div className="flex w-full justify-end gap-2">
        <Button size="sm" variant="outline" onClick={() => void copy()}>
          Copy link
        </Button>
      </div>
    </div>
  );
}

/** True once `at` has passed; re-renders when it does. */
function useExpired(at: number): boolean {
  const [expired, setExpired] = useState(() => Date.now() >= at);
  useEffect(() => {
    setExpired(Date.now() >= at);
    const timer = setTimeout(() => setExpired(true), Math.max(0, at - Date.now()));
    return () => clearTimeout(timer);
  }, [at]);
  return expired;
}

const dayFormat = new Intl.DateTimeFormat(undefined, { day: "numeric", month: "short" });
const timeFormat = new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" });
const relative = new Intl.RelativeTimeFormat(undefined, { numeric: "auto" });

function formatDay(at: number): string {
  return dayFormat.format(at);
}

function formatTime(at: number): string {
  return timeFormat.format(at);
}

/** "just now", "5 minutes ago", "yesterday". */
function formatAgo(at: number): string {
  const seconds = Math.round((at - Date.now()) / 1000);
  if (seconds > -60) return "just now";
  const minutes = Math.round(seconds / 60);
  if (minutes > -60) return relative.format(minutes, "minute");
  const hours = Math.round(minutes / 60);
  if (hours > -24) return relative.format(hours, "hour");
  return relative.format(Math.round(hours / 24), "day");
}
