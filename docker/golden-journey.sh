#!/usr/bin/env bash
# Runs the golden journey (e2e/golden-journey.spec.ts) in a browser against the
# Docker image, as CI does (plan step 6.6):
#
#   docker/golden-journey.sh [image]      # default: loom:local
#
# Loom listens on 127.0.0.1 inside its container, so Playwright runs in a
# container that shares Loom's network, as the Tailscale sidecar does. Both
# see the test's repositories at /projects. Both run as root, so git in Loom
# trusts the repositories the test made.
set -euo pipefail
export MSYS_NO_PATHCONV=1 # Git Bash on Windows would rewrite /work and /projects.

image=${1:-loom:local}
playwright=mcr.microsoft.com/playwright:v1.65.2-noble
run=loom-journey-$$
cleanup() {
  docker rm -f "$run" >/dev/null 2>&1 || true
  docker volume rm -f "$run-work" "$run-projects" >/dev/null 2>&1 || true
}
trap cleanup EXIT
cd "$(dirname "$0")/.."

echo "Installing the checkout's dependencies for Linux…"
git ls-files -co --exclude-standard -z | tar --null -T - -cf - |
  docker run -i --rm -e ELECTRON_SKIP_BINARY_DOWNLOAD=1 -e CI=1 \
    -v "$run-work:/work" -w /work node:24-bookworm \
    sh -c 'tar xf - && corepack enable && pnpm install --frozen-lockfile --reporter=silent'

# The test's own git calls (e2e/fixtures.ts, making repositories) go through
# the server's process tree, which runs loom-job. The Playwright image has no
# cargo, so the checkout borrows the image's build, where a source run looks.
docker run --rm --user 0 --entrypoint sh -v "$run-work:/work" "$image" -c \
  'mkdir -p /work/native/loom-job/target/release && cp /opt/loom/server/loom-job /work/native/loom-job/target/release/'

echo "Starting $image with the fake agent…"
docker run -d --name "$run" --user 0 \
  -e LOOM_AGENT=fake \
  -e GIT_AUTHOR_NAME="Loom CI" -e GIT_AUTHOR_EMAIL=ci@loom.invalid \
  -e GIT_COMMITTER_NAME="Loom CI" -e GIT_COMMITTER_EMAIL=ci@loom.invalid \
  -v "$run-projects:/projects" "$image" >/dev/null
for _ in $(seq 60); do
  docker exec "$run" loom status >/dev/null 2>&1 && break
  sleep 1
done
docker exec "$run" loom status

link=$(docker exec "$run" loom link --json | sed -n 's/.*"url": "\(.*\)".*/\1/p')
echo "Running the golden journey…"
if ! docker run --rm --network "container:$run" --ipc=host \
  -v "$run-work:/work" -w /work -v "$run-projects:/projects" \
  -e CI=1 -e LOOM_E2E_SIGN_IN="$link" -e LOOM_E2E_PROJECTS=/projects \
  "$playwright" npx playwright test e2e/golden-journey.spec.ts; then
  echo "The journey failed. Loom's log:"
  docker logs "$run"
  exit 1
fi
