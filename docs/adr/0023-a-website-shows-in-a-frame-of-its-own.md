# A website shows in a frame of its own, once the person says so

A Page can show another website in its text: a video, a map, a design. The rule before was that a Page never shows what lies on another website, since showing it tells that website something. The person asked for embeds, so a Page may now hold one, and three things keep what the old rule was for: nobody is contacted before a press, the website can reach nothing of Loom's, and it never shows beside a Custom block.

## Considered options

- **Showing every embed as the Page opens, as Notion does.** Rejected. Claude writes into Pages too, and what it read elsewhere may have told it to. An address with words of the Page in it, loaded by itself, sends them out with nobody pressing anything.
- **Allowing other websites in the policy of Loom's own page.** Rejected. That policy is part of the lock around a Custom block ([ADR 0016](0016-a-custom-block-runs-in-a-locked-frame.md)), which could then lead its own frame to any of them with rows in the address.
- **A list of websites that may show.** Rejected. Google, YouTube and most others on such a list let anybody make a page there. The list would only be in the person's way.

## Consequences

- **What the website learns.** Once it shows, what any website learns of a visit: the network's address, the browser, and in a browser that sends them its own cookies. YouTube also gets the address Loom is opened under, as it plays nothing otherwise; other websites can read that too in some browsers. None learns which Page it is in. YouTube shows from the address that keeps no cookies before a video plays, and Vimeo is asked not to track.
- **The press** counts for exactly this address, on this device (`apps/web/src/pages/shown-websites.ts`). Any other address asks again, whoever wrote it, and until then the line has all of it to read. Whoever puts one in themselves has said so.
- **The frame** is a page of Loom's (`packages/pages/src/embed-frame.ts`) that may hold any website over HTTPS and nothing else. It takes the address in a message from Loom's page alone, never from its own address, so a Custom block that leads its frame there gets an empty page.
- **What the website may do.** Run, and keep its sign-in as it does anywhere. It opens no window, saves no file, shows no dialog, can't lead Loom's page away, and gets no microphone, camera, place or notifications; the desktop app refuses these for every address but Loom's own. So what it would open in a new tab doesn't open; the line under it opens the website itself.
- **Not beside a Custom block.** Frames in one window can send each other messages, and no policy stops that. A block could hand its rows to a website that listens. So while a block runs in a window, a website there gives way and says why (`apps/web/src/blocks/running-blocks.ts`).
- **Many websites refuse** to be shown in others. The browser draws that, and nothing tells Loom, so the line that leads there always stands under it.
- Claude can put one in, by a line of Markdown, and sees only that line. `e2e/block-lock.spec.ts` tries the frame from inside a block.
