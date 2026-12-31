// The frame of a custom block in Storybook, whose own server isn't Loom's: the same page
// under the same headers, at the same place.

import { blockFrameHeaders, blockFramePage, blockFrameRoute } from "@loom/blocks";

export const blockFrame = {
  name: "loom:block-frame",
  configureServer(server: {
    middlewares: {
      use: (
        route: string,
        serve: (
          request: unknown,
          response: {
            setHeader: (name: string, value: string) => void;
            end: (page: string) => void;
          },
        ) => void,
      ) => void;
    };
  }) {
    server.middlewares.use(blockFrameRoute, (_request, response) => {
      for (const [name, value] of Object.entries(blockFrameHeaders)) {
        response.setHeader(name, value);
      }
      response.end(blockFramePage);
    });
  },
};
