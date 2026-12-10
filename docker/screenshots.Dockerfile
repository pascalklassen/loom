# Where story screenshots are taken, on every machine and in CI
# (tools/scripts/screenshots.mjs builds it). Playwright's image pins Chromium,
# the libraries it loads and the fonts it falls back to, so a reference image
# reads the same pixels everywhere. Its Node is newer than the repo allows, so
# the Node and pnpm the repo names go on top.
ARG PLAYWRIGHT_VERSION
FROM mcr.microsoft.com/playwright:v${PLAYWRIGHT_VERSION}-noble

ARG NODE_VERSION
ARG PNPM_VERSION
RUN arch="$(dpkg --print-architecture | sed 's/amd64/x64/')" \
  && curl -fsSL "https://nodejs.org/dist/v${NODE_VERSION}/node-v${NODE_VERSION}-linux-${arch}.tar.gz" \
    | tar -xz -C /usr/local --strip-components=1 \
  && npm install --global "pnpm@${PNPM_VERSION}" \
  && node --version && pnpm --version
