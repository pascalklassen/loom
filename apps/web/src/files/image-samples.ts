// An image for stories: a bundled sample stands in for the server's image
// route, which a story never reaches.

import type { ImageSource } from "./image-source.ts";
import sample from "./sample-image.svg";

/** An 800 × 500 image: larger than a story's tab, so it opens fitted. */
export const sampleImage = sample;

/** Every image of a checkout, in a story: the sample. */
export const storyImageSource: ImageSource = () => sample;
