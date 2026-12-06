# Serving Loom

A **Served Loom** runs on a Linux server from a Docker image, and the people who use it sign in from their browsers as **Users**. The desktop app is unchanged: nobody signs in there. ADR 0010 records why it is shaped this way.

> **Users are not isolated from each other.** Claude Code runs shell commands as the container's one OS user, so any User can reach every folder in the container, every other User's Profile credentials and GitHub token, and Loom's database. Loom hides what isn't a User's own, but it cannot protect it. Only give access to people you would give a shell on that server.

The image holds Loom, Node, git, gh and a pinned Claude Code that never updates itself. It is published for x86_64 Linux as `ghcr.io/pascalklassen/loom`, tagged with each Release's Version (`0.7.0`) and `latest`.

## Running it

Loom needs two things from you: the public URL people reach it at, `APP_URL`, and a key, `APP_KEY`, that signs their sessions and encrypts their GitHub tokens. Make the key once and keep it:

```sh
echo "base64:$(openssl rand -base64 32)"
```

Then start Loom:

```sh
docker run --detach --name loom --restart unless-stopped \
    --publish 127.0.0.1:7420:7420 \
    --volume loom-data:/data \
    --volume /srv/projects:/projects \
    --env APP_URL=https://loom.example.com \
    --env APP_KEY=base64:... \
    ghcr.io/pascalklassen/loom:latest
```

Loom listens on port 7420 on every interface of the container. Publishing it to `127.0.0.1` on the server, as above, leaves the reverse proxy as the only way in. Each new container migrates the database before it serves. `GET /up` answers once it is ready.

A new key signs everyone out and loses every User's GitHub token, which they then paste again in their settings.

## Volumes

Everything Loom keeps lives in `/data`, Loom's home: the database, the Profiles' Claude Code config dirs and logins, the folders of Chats without a Project, the Worktrees and repositories of Folder Projects, and the container's own git, gh and Claude Code settings. `/data` is the one thing to back up, and the one thing that survives a new image.

Back it up while Loom is stopped, because the database is SQLite in WAL mode:

```sh
docker stop loom
docker run --rm --volume loom-data:/data --volume "$PWD":/backup debian \
    tar czf /backup/loom-data.tgz -C /data .
docker start loom
```

## Mounting Projects

A Project is a folder Loom can read and write. Mount the folders that hold your Projects into the container, then register them in Loom by their path inside it, such as `/projects/shop`.

Loom runs as the `node` user, uid 1000. The mounted folders must belong to it, or git refuses to work in them:

```sh
sudo chown -R 1000:1000 /srv/projects
```

A git Project's Worktrees live in its own `.loom/worktrees` folder, on the mount. A Project registered from a folder that isn't mounted lives only as long as the container, so keep every Project under a mount, or under `/data`.

## Behind a reverse proxy

Loom serves plain HTTP and never handles certificates. Put it behind a reverse proxy that provides HTTPS, and set `APP_URL` to the URL people type, with `https://` and without a trailing slash.

Loom's pages stream live updates, so the proxy must pass responses on as they come rather than buffer them. Caddy does so by default:

```
loom.example.com {
    reverse_proxy 127.0.0.1:7420
}
```

With nginx, turn buffering off and leave the read timeout long:

```nginx
server {
    server_name loom.example.com;
    listen 443 ssl;
    # ssl_certificate ... as usual

    location / {
        proxy_pass http://127.0.0.1:7420;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_buffering off;
        proxy_read_timeout 1h;
    }
}
```

Claude Code runs beside Loom inside the container, so it reaches Loom on `127.0.0.1` whatever `APP_URL` says. So do `loom start`, `loom stop` and the health check.

## The first User

Nobody can sign in until there is a User, and there is no sign-up page. Make the first one inside the container:

```sh
docker exec -it loom loom user:add "Ada Lovelace" ada@example.com
```

It asks for a password. Once signed in, Ada adds everyone else on the Users page, where any User can also remove a User, restore one, or reset their password. If the last person who knows a password forgets it:

```sh
docker exec -it loom loom user:password ada@example.com
```

## What each User sets up

- **A Profile, logged in to Claude.** On the Profiles page, add a Profile and log it in: open the link Loom shows in your own browser, sign in to Claude, and paste the code it gives back into Loom. Each User's Sessions run on their own Profiles, and a User without one starts none: the container's own Claude login is nobody's.
- **A GitHub token.** In their settings, so that what Loom publishes for their work goes out as them. Without one, a User can Grill, Spec, Implement and run Gates, and is stopped at the first step that publishes. Loom doesn't read from GitHub for them either, such as fetching a Project or listing its Issues: the server's own logins aren't theirs.

## Upgrading

Pull the newer image and replace the container, with the same volumes and variables:

```sh
docker pull ghcr.io/pascalklassen/loom:latest
docker stop loom && docker rm loom
docker run ...   # the same command as before
```

Loom and its Claude Code move forward together: the container never updates either itself, and a Served Loom offers no Updates. Running Sessions end when the container stops; they become Interrupted and continue with their next message. Back up `/data` first, because the new Version migrates the database and an older image can't read it after. To stay on a Version, pull its tag, such as `ghcr.io/pascalklassen/loom:0.7.0`, rather than `latest`.
