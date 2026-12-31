// The frame a website shows in, in Storybook. What stands in for Loom's own page takes the
// address the same way, and draws a sample instead of going to that website: a story needs no
// internet. The page itself is tested in e2e/block-lock.spec.ts.

import { embedFrameRoute, waitingStyle } from "@loom/pages";
import type { blockFrame } from "./block-frame.ts";

const video = `<style>body{display:grid;place-items:center;background:linear-gradient(#5b7f95,#3f5f3a)}
i{width:68px;height:48px;border-radius:12px;background:#c4302b;display:grid;place-items:center}
i::after{content:"";border:10px solid transparent;border-left:17px solid #fff;margin-left:12px}</style><i></i>`;
const page = `<style>body{background:#fff;color:#222;font:16px/1.5 sans-serif;padding:32px;box-sizing:border-box}
h1{font-size:26px;margin:0 0 12px}div{height:90px;background:#dfe9d8;margin:16px 0}</style>
<h1>Raised beds, step by step</h1><p>Larch lasts longest. Line the boards, not the ground.</p><div></div>
<p>Fill the lowest third with branches, then leaves, then soil.</p>`;

const sample = `<!doctype html><meta charset="utf-8"><style>${waitingStyle}</style><body><script>
addEventListener("message", ({ source, data }) => {
  if (source !== parent || data.type !== "show-website") return;
  document.body.dataset.source = data.source;
  // One that takes its time.
  if (data.source.includes("slow")) {
    document.body.innerHTML = '<div role="status" aria-label="' + data.waiting + '"></div>';
    return;
  }
  document.body.innerHTML = /youtube|vimeo/.test(data.source) ? ${JSON.stringify(video)} : ${JSON.stringify(page)};
});
</script>`;

export const embedFrame: typeof blockFrame = {
  name: "loom:embed-frame",
  configureServer(server) {
    server.middlewares.use(embedFrameRoute, (_request, response) => {
      response.setHeader("Content-Type", "text/html; charset=utf-8");
      response.end(sample);
    });
  },
};
