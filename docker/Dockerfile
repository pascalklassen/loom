# Loom with no window (plan step 6.6, docs/docker.md): `loom serve` with Node,
# git, the GitHub CLI and Claude Code. It listens on 127.0.0.1 inside the
# container only (docs/decisions/loopback-security.md, "Remote access");
# reach it through the Tailscale sidecar in docker/compose.yaml.
#
#   docker build -f docker/Dockerfile -t loom .

ARG NODE_VERSION=24

# loom-job, the launcher every child of the server runs under
# (docs/decisions/agent-processes.md).
FROM rust:1-bookworm AS loom-job
WORKDIR /src
COPY native/loom-job ./
RUN cargo build --release --locked

FROM node:${NODE_VERSION}-bookworm AS build
# The server, the web app and the `loom` command; Electron is not needed.
# The server's build copies the launcher from the Rust stage, without cargo.
ENV ELECTRON_SKIP_BINARY_DOWNLOAD=1 CI=1 LOOM_JOB_PREBUILT=/opt/loom-job/loom-job
WORKDIR /src
RUN corepack enable
COPY . .
COPY --from=loom-job /src/target/release/loom-job /opt/loom-job/loom-job
RUN pnpm install --frozen-lockfile \
 && pnpm --filter @loom/web build \
 && pnpm --filter @loom/server build \
 && pnpm --filter @loom/cli build

FROM node:${NODE_VERSION}-bookworm-slim
# Pinned like every dependency: at least a few days old when chosen.
ARG CLAUDE_CODE_VERSION=2.1.333
RUN apt-get update \
 && apt-get install -y --no-install-recommends ca-certificates curl git gnupg procps tini \
 && curl -fsSL https://cli.github.com/packages/githubcli-archive-keyring.gpg \
      -o /usr/share/keyrings/githubcli-archive-keyring.gpg \
 && echo "deb [arch=$(dpkg --print-architecture) signed-by=/usr/share/keyrings/githubcli-archive-keyring.gpg] https://cli.github.com/packages stable main" \
      > /etc/apt/sources.list.d/github-cli.list \
 && apt-get update \
 && apt-get install -y --no-install-recommends gh \
 && rm -rf /var/lib/apt/lists/* \
 && npm install -g "@anthropic-ai/claude-code@${CLAUDE_CODE_VERSION}" \
 && npm cache clean --force

# The same layout as the desktop app's resources folder, so `loom` finds the
# server and the web build beside it (apps/cli/src/layout.ts).
COPY --from=build /src/apps/server/dist /opt/loom/server
COPY --from=build /src/apps/web/dist /opt/loom/web
COPY --from=build /src/apps/cli/dist /opt/loom/cli
COPY --chmod=755 docker/loom /usr/local/bin/loom

# /data: loom.db and server.json. /worktrees: the Worktree root.
# /projects: the repositories Loom works in. /home/node: Claude Code's
# sign-in, the GitHub CLI's, and git's identity.
ENV LOOM_DATA_DIR=/data LOOM_WORKTREE_ROOT=/worktrees
RUN mkdir -p /data /worktrees /projects \
 && chown node:node /data /worktrees /projects
USER node
WORKDIR /home/node
VOLUME ["/data", "/worktrees", "/projects", "/home/node"]

HEALTHCHECK --interval=30s --timeout=10s --start-period=20s CMD loom status >/dev/null || exit 1
# tini reaps what agents leave behind and passes SIGTERM to `loom`, which
# passes it to the server.
ENTRYPOINT ["tini", "--", "loom"]
CMD ["serve"]
