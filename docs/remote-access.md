# Opening Loom on your phone

Loom listens on this computer only (`127.0.0.1`). To open it on a phone or
another computer, put Tailscale Serve in front of it. Serve gives Loom an HTTPS
address on your tailnet, which the phone needs for notifications and to install
Loom as an app. Nothing is opened to the internet.

The rules behind this are in `docs/decisions/loopback-security.md`.

## Once

1. **Install Tailscale** on this computer and on the phone
   (https://tailscale.com/download), and sign in to the same tailnet on both.
2. **Turn on HTTPS certificates** for your tailnet: in the Tailscale admin
   console, DNS, enable MagicDNS and HTTPS Certificates. Serve can't run
   without them; it prints a link to this page if they are off.
3. **Find Loom's port.** Open Loom's Doctor: the "Remote access" check names
   the command with the port in it. A `loom serve` uses 7430 unless you gave
   it `--port`.
4. **Serve that port** in a terminal on this computer:

   ```
   tailscale serve --bg 7430
   ```

   `--bg` keeps it running across restarts of Tailscale and of the computer.
   `tailscale serve status` shows the address, such as
   `https://desk.your-tailnet.ts.net`.
5. **Tell Loom the address.** In Settings, Remote access, enter that address
   and save. For `loom serve`, pass `--public-origin https://desk.your-tailnet.ts.net`
   or set `LOOM_PUBLIC_ORIGIN` instead.
6. **Restart Loom.** It reads the address at start. The Doctor's "Remote
   access" check then passes.

## Each new device

In Settings, Devices, choose **Open on another device** and scan the code
with the phone, or send it the link. The link works once, for 10 minutes. The
phone then stays signed in until you revoke it there, or until it goes unused
for 30 days.

## Installing Loom on the phone

Loom is a web app the phone can install. In Chrome on Android, once signed in,
open the menu and choose **Install app** (or **Add to Home screen**). Loom then
opens from its icon without the browser's address bar, on **Needs you**: what
your agents are waiting on, across Projects, ready to answer.

Install works over the `https://` address only, not over a plain `http://` one.

## Notifications on the phone

On the phone, in Loom's Settings, Devices, choose **Get notifications here**
on the row marked "This browser", and allow notifications when Chrome asks.
**Send a test** checks the way through.

Loom then notifies the phone when an agent waits on you and you are away: no
Loom window on a screen with input in the last three minutes, or the computer
locked. A click opens that Chat or workspace. The rules are in
`docs/decisions/notifications.md`.

## Turning it off

```
tailscale serve --https=443 off
```

Then clear the address in Settings and restart Loom. Revoke any devices you no
longer use.

## What Tailscale Serve does to requests

Checked against Tailscale's source on 2026-12-08:

- The original `Host` reaches Loom (`desk.your-tailnet.ts.net`), and Loom
  accepts it because it is the public origin's host.
- Serve sets `X-Forwarded-For` to the caller's tailnet address and strips any
  copy the caller sent. Loom shows it in Settings, Devices as "from the
  tailnet", and trusts it for nothing.
- Serve also sends `Tailscale-User-Login` and similar headers. Loom ignores
  them, because a local process could send them too.
- WebSockets pass through over HTTP/1.1.
