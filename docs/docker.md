# Running Loom in Docker

The image runs `loom serve`: Loom with no window, plus git, the GitHub CLI and
Claude Code. Inside the container Loom listens on `127.0.0.1` only. A
Tailscale container beside it shares its network and publishes Loom over HTTPS
on your tailnet. No port is opened on the Docker host, and nothing is open to
the internet.

`docs/remote-access.md` covers the same setup for the desktop app.

## Once

1. **Turn on HTTPS certificates** for your tailnet: in the Tailscale admin
   console, DNS, enable MagicDNS and HTTPS Certificates.
2. **Make an auth key**: admin console, Settings, Keys, "Generate auth key".
3. **Fill in `docker/.env`**:

   ```
   cp docker/.env.example docker/.env
   ```

   Set `TS_AUTHKEY`, the machine name `LOOM_TS_HOSTNAME` (default `loom`), and
   `LOOM_PUBLIC_ORIGIN`: `https://<machine name>.<your tailnet>.ts.net`.
4. **Start it**:

   ```
   docker compose -f docker/compose.yaml up -d --build
   ```

5. **Sign in Claude Code and the GitHub CLI** inside the container. Both keep
   their sign-in in the `home` volume, so this is once:

   ```
   docker compose -f docker/compose.yaml exec -it loom claude
   docker compose -f docker/compose.yaml exec -it loom gh auth login
   docker compose -f docker/compose.yaml exec loom git config --global user.name "Your Name"
   docker compose -f docker/compose.yaml exec loom git config --global user.email you@example.com
   ```

   In `claude`, type `/login` and follow the link it prints.
6. **Sign in a browser**. Print a sign-in link and open it on a device on your
   tailnet. It works once, for 10 minutes:

   ```
   docker compose -f docker/compose.yaml exec loom loom link
   ```

## Your home network

Loom fetches the pictures of what you paste from websites, but never from your
own network. In a container it can't tell your network's public IPv6 addresses
from anyone else's. If devices at home have such addresses and answer without a
sign-in, block them for the container in the host's firewall. Why:
`docs/adr/0007-agents-see-one-project.md`.

## Projects

Loom works on repositories inside the container, under `/projects`. Clone one
there, then add `/projects/<name>` on Loom's Projects page:

```
docker compose -f docker/compose.yaml exec loom git clone https://github.com/you/repo /projects/repo
```

## Volumes

| Volume | Holds |
|---|---|
| `data` | `loom.db`, its backups in `backups/`, and `server.json` while Loom runs |
| `worktrees` | the Worktree root |
| `projects` | the repositories Loom works in |
| `home` | Claude Code's, the GitHub CLI's and git's sign-in and settings |
| `tailscale` | the Tailscale node's state |

## Everyday

- `docker compose -f docker/compose.yaml exec loom loom status` shows whether
  agents are working. The container's health check runs the same command.
- `docker compose -f docker/compose.yaml stop` stops Loom cleanly. It stops
  agents mid-turn, so check `loom status` first.
- Update by pulling the new source and running `up -d --build` again.
