import { blockFrame } from "./block-frame.ts";
import { embedFrame } from "./embed-frame.ts";
import { defineMain } from "@storybook/tanstack-react/node";

export default defineMain({
  stories: [
    "../src/**/*.mdx",
    "../src/**/*.stories.@(js|jsx|mjs|ts|tsx)",
    // The ui kit has no Storybook of its own; its stories render here.
    "../../../packages/ui/src/**/*.stories.@(ts|tsx)",
  ],
  addons: [
    "@chromatic-com/storybook",
    "@storybook/addon-vitest",
    "@storybook/addon-a11y",
    "@storybook/addon-docs",
    "@storybook/addon-themes",
  ],
  framework: "@storybook/tanstack-react",
  viteFinal: (config) => ({
    ...config,
    plugins: [...(config.plugins ?? []), blockFrame, embedFrame],
  }),
});
