# Opening Loom on your phone

Loom listens on this computer only (`127.0.0.1`). To open it on a phone or
another computer, put Tailscale Serve in front of it. Serve gives Loom an HTTPS
address on your tailnet, which the phone needs for notifications and to install
Loom as an app. Nothing is opened to the internet.

## Once

1. **Install Tailscale** on this computer and on the phone
   (https://tailscale.com/download), and sign in to the same tailnet on both.
2. **Turn on HTTPS certificates** for your tailnet: in the Tailscale admin
   console, DNS, enable MagicDNS and HTTPS Certificates. Serve can't run
   without them; it prints a link to this page if they are off.
3. **Find Loom's port.** In Settings, Doctor, the "Remote access" check names the
   command with the port in it. A `loom serve` uses 7430 unless you gave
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
6. **Restart Loom.** It reads the address at start. Doctor's "Remote access"
   check, in Settings, then passes.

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

## The Quick note icon

A second icon opens the Quick note box and nothing else of Loom, also while the
computer is asleep.

1. On the phone, once signed in, open Loom's address with `/quick-note/` at its
   end in an ordinary tab, not a private one: `https://desk.your-tailnet.ts.net/quick-note/`.
2. In **Chrome**, open the menu and choose **Add to Home screen**, then **Install**.
   In **Firefox**, open the menu and choose **Add app to Home screen**, or
   **Add to Home screen**.
3. Open it once from its icon while the computer is awake. From then on the phone
   has the page.

What you save there waits on the phone, photos included, until the computer has
it, and the page says how many wait. They are sent the next time you open Quick
note or Loom on that phone with the computer awake, each into the note of the
day you wrote it. Nothing is sent while both are closed. If the Database a
Task or a row was for is gone by then, Loom asks where it goes, and if a row no
longer fits its Database, what becomes of the rest.

- After an update of Loom the phone gets the new page by itself, the next time
  Quick note or Loom is open there with the computer awake.
- A phone that was revoked, or not used for 30 days, keeps what waits. Sign in
  again with a new code, in the same browser, and it is sent.
- Clearing the browser's data for this address, or uninstalling the browser,
  removes what still waits there. A browser may also do that itself when the
  phone runs out of room, unless it promised not to; the page says so then.

### Trying it on your phone

Only a real phone shows these. After adding both icons:

1. Loom's icon opens Loom, and the Quick note icon opens the box. Neither opens
   the other, nor takes its place on the home screen.
2. Put the computer to sleep, turn on flight mode and open Quick note from its
   icon: the box is there. Whether the keyboard comes up by itself or with one tap
   is the browser's to say.
3. Save a note with a photo: "Waiting on this phone: 1". Close the app, open it
   again, and it still waits.
4. Wake the computer, turn off flight mode, and open Quick note or Loom: the note is
   in the day's note once, with its photo.

If the browser keeps only one of the two icons, use Quick note as a bookmark in
that browser: the page and what waits work the same there.

## Notifications on the phone

On the phone, in Loom's Settings, Devices, choose **Get notifications here**
on the row marked "This browser", and allow notifications when Chrome asks.
**Send a test** checks the way through.

Loom then notifies the phone when an agent waits on you and you are away: no
Loom window on a screen with input in the last three minutes, or the computer
locked. A click opens that Chat or workspace.

What a Date in a Database reminds you of ("Remind me" in its settings) comes whether you
are at Loom or not. It holds titles and the day, and nothing else.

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
