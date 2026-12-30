// Settings → Devices: the browsers signed in to this Loom, with Rename and
// Revoke, and a sign-in link for another device. Each can get notifications:
// turned on in that browser, sent a test, or turned off from anywhere. In the
// desktop app, also whether this computer starts Loom.

import { agoInWords, dateFormat, t } from "@loom/language";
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
import { sayWithReason, withReason } from "../failure.ts";
import {
  pushSupport,
  subscribeThisBrowser,
  unsubscribeThisBrowser,
  type PushSupport,
} from "../install/push.ts";
import { client, orpc } from "../rpc/client.ts";
import { copyText } from "../shell/copy-text.ts";
import { useDevices, useSelfDeviceId } from "./devices-query.ts";
import { Section } from "./section.tsx";
import { StartAtSignIn } from "./start-at-sign-in.tsx";

export function DevicesSection() {
  const devices = useDevices();
  const selfId = useSelfDeviceId();
  return (
    <Section
      id="devices"
      title={t("settings.devices.title")}
      note={t("settings.devices.note")}
      action={<SignInLinkButton />}
    >
      {devices === undefined ? (
        <p aria-busy="true" className="text-row text-muted-foreground">
          {t("settings.devices.loading")}
        </p>
      ) : devices.length === 0 ? (
        <p className="text-row text-muted-foreground">{t("settings.devices.none")}</p>
      ) : (
        <ul
          aria-labelledby="devices-label"
          className="flex flex-col divide-y rounded-xl shadow-card"
        >
          {devices.map((device) => (
            <DeviceRow key={device.id} device={device} isSelf={device.id === selfId} />
          ))}
        </ul>
      )}
      <StartAtSignIn />
    </Section>
  );
}

function whenSeen({ signedInAt, lastSeenAt, lastSeenFrom: address }: Device): string {
  const seen = { day: formatDay(signedInAt), ago: formatAgo(lastSeenAt) };
  return address
    ? t("settings.devices.seenFrom", { ...seen, address })
    : t("settings.devices.seen", seen);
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
            {isSelf && (
              <span className="text-2xs text-muted-foreground">
                {t("settings.devices.thisBrowser")}
              </span>
            )}
          </span>
        )}
        <span className="text-2xs text-muted-foreground">{whenSeen(device)}</span>
        <PushControls device={device} isSelf={isSelf} />
      </div>
      {!renaming && (
        <Button
          size="icon-sm"
          variant="ghost"
          aria-label={t("settings.devices.rename", { device: device.name })}
          onClick={() => setRenaming(true)}
        >
          <Pencil />
        </Button>
      )}
      <RevokeButton device={device} isSelf={isSelf} />
    </li>
  );
}

const supportNote = {
  insecure: () => t("settings.devices.insecure"),
  unsupported: () => t("settings.devices.unsupported"),
  blocked: () => t("settings.devices.blocked"),
} satisfies Record<Exclude<PushSupport, "ok" | "desktop">, () => string>;

/** Notifications for one Device: on or off, and a test. */
function PushControls({ device, isSelf }: { device: Device; isSelf: boolean }) {
  const support = isSelf ? pushSupport() : "ok";
  const turnOn = useMutation({
    mutationFn: async () => {
      const { publicKey } = await client.device.pushKey();
      return client.device.subscribePush(await subscribeThisBrowser(publicKey));
    },
    onError: (error) => sayWithReason(t("settings.devices.turnOnFailed"), error),
  });
  const turnOff = useMutation({
    mutationFn: async () => {
      if (isSelf) await unsubscribeThisBrowser();
      return client.device.unsubscribePush({ id: device.id });
    },
    onError: (error) => sayWithReason(t("settings.devices.turnOffFailed"), error),
  });
  const test = useMutation({
    ...orpc.device.testPush.mutationOptions(),
    onSuccess: ({ delivered }) =>
      delivered
        ? toast.success(t("settings.devices.testSent", { device: device.name }))
        : toast.error(t("settings.devices.testRefused", { device: device.name })),
    onError: (error) => sayWithReason(t("settings.devices.testFailed"), error),
  });

  if (device.push) {
    return (
      <div className="mt-1 flex flex-wrap items-center gap-2">
        <span className="flex items-center gap-1 text-2xs text-muted-foreground">
          <Bell className="size-3" />
          {t("settings.devices.notificationsOn")}
        </span>
        <Button
          size="xs"
          variant="outline"
          disabled={test.isPending}
          onClick={() => test.mutate({ id: device.id })}
        >
          {test.isPending ? t("settings.devices.sending") : t("settings.devices.sendTest")}
        </Button>
        <Button
          size="xs"
          variant="ghost"
          disabled={turnOff.isPending}
          onClick={() => turnOff.mutate()}
        >
          {turnOff.isPending ? t("settings.devices.turningOff") : t("settings.devices.turnOff")}
        </Button>
      </div>
    );
  }
  // Only the browser itself can subscribe; other rows just say it's off.
  if (!isSelf) return null;
  if (support !== "ok" && support !== "desktop") {
    return <span className="mt-1 text-2xs text-muted-foreground">{supportNote[support]()}</span>;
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
        {turnOn.isPending ? t("settings.devices.turningOn") : t("settings.devices.getHere")}
      </Button>
    </div>
  );
}

function RenameForm({ device, onDone }: { device: Device; onDone: () => void }) {
  const [name, setName] = useState(device.name);
  const rename = useMutation({
    ...orpc.device.rename.mutationOptions(),
    onSuccess: onDone,
    onError: (error) => sayWithReason(t("settings.devices.renameFailed"), error),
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
        aria-label={t("settings.devices.name")}
        maxLength={80}
        value={name}
        onChange={(event) => setName(event.target.value)}
      />
      <Button type="submit" size="sm" variant="outline" disabled={!next || rename.isPending}>
        {t("settings.save")}
      </Button>
      <Button type="button" size="sm" variant="ghost" onClick={onDone}>
        {t("common.cancel")}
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
    onError: (error) => sayWithReason(t("settings.devices.revokeFailed"), error),
  });
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button size="sm" variant="ghost">
          {t("settings.devices.revoke")}
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t("settings.devices.askRevoke", { device: device.name })}</DialogTitle>
          <DialogDescription>
            {isSelf ? t("settings.devices.signsOutHere") : t("settings.devices.signsOutThere")}
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <DialogClose asChild>
            <Button variant="outline">{t("settings.devices.keep")}</Button>
          </DialogClose>
          <Button
            variant="destructive"
            disabled={revoke.isPending}
            onClick={() => revoke.mutate({ id: device.id })}
          >
            {t("settings.devices.revoke")}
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
          {t("settings.devices.another")}
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t("settings.devices.another")}</DialogTitle>
          <DialogDescription>{t("settings.devices.scan")}</DialogDescription>
        </DialogHeader>
        {link.data ? (
          <LinkView link={link.data} onRenew={() => link.mutate(undefined)} />
        ) : link.isError ? (
          <p className="text-row text-destructive">
            {withReason(t("settings.devices.linkFailed"), link.error)}
          </p>
        ) : (
          <p aria-busy="true" className="flex items-center gap-2 text-row text-muted-foreground">
            <Loader2 className="animate-spin" />
            {t("settings.devices.makingLink")}
          </p>
        )}
      </DialogContent>
    </Dialog>
  );
}

function LinkView({ link, onRenew }: { link: SignInLink; onRenew: () => void }) {
  const expired = useExpired(link.expiresAt);
  if (expired) {
    return (
      <div className="flex flex-col items-start gap-2">
        <p className="text-row text-muted-foreground">{t("settings.devices.linkExpired")}</p>
        <Button size="sm" onClick={onRenew}>
          {t("settings.devices.newLink")}
        </Button>
      </div>
    );
  }
  return (
    <div className="flex flex-col items-center gap-3">
      <QrCode value={link.url} label={t("settings.devices.linkCode")} />
      <p className="w-full font-mono text-2xs break-all select-all">{link.url}</p>
      <p className="w-full text-2xs text-muted-foreground">
        {t("settings.devices.worksOnce", { time: formatTime(link.expiresAt) })}
      </p>
      <div className="flex w-full justify-end gap-2">
        <Button size="sm" variant="outline" onClick={() => copyText(link.url, "link")}>
          {t("settings.devices.copyLink")}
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

const formatDay = dateFormat({ day: "numeric", month: "short" });
const formatTime = dateFormat({ timeStyle: "short" });

/** "just now", "5 minutes ago", "yesterday". */
function formatAgo(at: number): string {
  const seconds = Math.round((at - Date.now()) / 1000);
  if (seconds > -60) return t("days.justNow");
  const minutes = Math.round(seconds / 60);
  if (minutes > -60) return agoInWords(minutes, "minute");
  const hours = Math.round(minutes / 60);
  if (hours > -24) return agoInWords(hours, "hour");
  return agoInWords(Math.round(hours / 24), "day");
}
