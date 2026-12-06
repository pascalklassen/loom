# A Served Loom (ADR 0010): `loom serve` headless on x86_64 Linux, with the Claude Code, git, gh and
# Node it drives. The operator supplies APP_URL and APP_KEY; see docs/serving.md.

FROM node:24-bookworm-slim AS assets
WORKDIR /src
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npm run build

FROM rust:1-bookworm AS binary
WORKDIR /src
# Keeps the build inside the cache mount below, not in the shared folder .cargo/config.toml names.
ENV CARGO_BUILD_BUILD_DIR=/src/target
COPY . .
RUN --mount=type=cache,target=/usr/local/cargo/registry \
    --mount=type=cache,target=/src/target \
    cargo build --release --locked --bin loom \
    && cp target/release/loom /loom

FROM node:24-bookworm-slim

# Claude Code is pinned and never updates itself: a newer image brings a newer one.
ARG CLAUDE_CODE_VERSION=2.1.337

RUN apt-get update \
    && apt-get install -y --no-install-recommends ca-certificates curl git openssh-client tini \
    && curl -fsSL https://cli.github.com/packages/githubcli-archive-keyring.gpg \
        -o /usr/share/keyrings/githubcli-archive-keyring.gpg \
    && echo "deb [arch=amd64 signed-by=/usr/share/keyrings/githubcli-archive-keyring.gpg] https://cli.github.com/packages stable main" \
        > /etc/apt/sources.list.d/github-cli.list \
    && apt-get update \
    && apt-get install -y --no-install-recommends gh \
    && rm -rf /var/lib/apt/lists/* \
    && npm install -g "@anthropic-ai/claude-code@${CLAUDE_CODE_VERSION}" \
    && npm cache clean --force

# Who commits when no one says otherwise, such as Claude Code in a Worktree. Loom names its own.
RUN git config --system user.name Loom \
    && git config --system user.email loom@localhost \
    && git config --system init.defaultBranch main

WORKDIR /opt/loom
COPY --from=assets /src/public/build public/build
COPY public/brand public/brand
COPY public/favicon.svg public/favicon.svg
COPY resources/views resources/views
COPY plugin plugin
COPY --from=binary /loom /usr/local/bin/loom

RUN mkdir -p /data && chown node:node /data /opt/loom

ENV LOOM_SERVED=true \
    LOOM_HOME=/data \
    HOME=/data/home \
    APP_NAME=Loom \
    APP_ENV=production \
    APP_DEBUG=false \
    APP_BASE_PATH=/opt/loom \
    SERVER_HOST=0.0.0.0 \
    SERVER_PORT=7420 \
    LOG_CHANNEL=stderr \
    LOG_LEVEL=info \
    DB_CONNECTION=sqlite \
    DATABASE_URL="sqlite:///data/database.sqlite?mode=rwc&journal_mode=wal&synchronous=normal&busy_timeout=5000" \
    SESSION_DRIVER=database \
    CACHE_STORE=memory \
    QUEUE_CONNECTION=sync \
    BROADCAST_CONNECTION=log \
    INERTIA_SSR=false \
    DISABLE_AUTOUPDATER=1

USER node
VOLUME /data
EXPOSE 7420

HEALTHCHECK --interval=30s --timeout=5s --start-period=30s \
    CMD curl -fsS http://127.0.0.1:7420/up || exit 1

# tini reaps what Claude Code's shell commands leave behind, which a server as PID 1 never would.
ENTRYPOINT ["/usr/bin/tini", "--"]
# Each new image migrates the database before it serves.
CMD ["sh", "-c", "mkdir -p \"$HOME\" && loom migrate --force && exec loom serve"]
