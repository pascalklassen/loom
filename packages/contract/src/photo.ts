// Photos from Pexels, for a Page's cover. The person's own free key opens the search; it
// stays on the server, and no client ever gets it back. Loom asks Pexels itself, also for
// the small pictures of what was found, so a window asks no other site for anything.

import { z } from "zod";
import { fetchedPicture } from "./attachment.ts";
import { defineContract, procedure } from "./procedure.ts";

/** Pexels' own number of a photo. */
export const photoId = z.int().positive();

const onPexels = z.url({ protocol: /^https$/, hostname: /^(?:www\.)?pexels\.com$/ }).max(1000);

/** Who took a photo, and where it is on Pexels. */
export const photoCredit = z.object({ name: z.string().min(1).max(200), page: onPexels });
export type PhotoCredit = z.infer<typeof photoCredit>;

/** One that was found. `photoUrl` leads to a small picture of it. */
export const photo = z.object({
  id: photoId,
  /** What it shows, in Pexels' words; may be empty. */
  shows: z.string(),
  by: photoCredit,
  /** What it is on the whole, such as #3d7ea6, to stand there until the picture has come. */
  colour: z.string().nullable(),
});
export type Photo = z.infer<typeof photo>;

/** Why there is no answer: Pexels doesn't take the key, wants no more questions this hour, or isn't reached. */
export const photoTrouble = z.enum(["no-key", "wrong-key", "too-often", "not-reached"]);
export type PhotoTrouble = z.infer<typeof photoTrouble>;

/** The colours that Pexels knows by name. */
export const photoColours = [
  "red",
  "orange",
  "yellow",
  "green",
  "turquoise",
  "blue",
  "violet",
  "pink",
  "brown",
  "black",
  "gray",
  "white",
] as const;

export const maxPhotoWords = 100;
export const photosAtOnce = 24;

export const photoContract = defineContract({
  /** Whether there is a key. */
  hasKey: procedure({ permission: "read", callers: ["person"] }).output(z.boolean()),
  /** Keeps the key once Pexels takes it; null forgets it. Answers why it wasn't kept, else null. */
  setKey: procedure({ permission: "admin", callers: ["person"] })
    .input(z.object({ key: z.string().trim().min(1).max(200).nullable() }))
    .output(z.object({ trouble: photoTrouble.nullable() })),
  search: procedure({ permission: "operate", callers: ["person"] })
    .input(
      z.object({
        words: z.string().trim().min(1).max(maxPhotoWords),
        page: z.int().min(1).max(50).default(1),
      }),
    )
    .output(
      z.union([
        z.object({ photos: z.array(photo), more: z.boolean() }),
        z.object({ trouble: photoTrouble }),
      ]),
    ),
  /** Has Loom keep its own copy of one that was found. Null when that can't be. */
  take: procedure({ permission: "operate", callers: ["person"] })
    .input(z.object({ id: photoId }))
    .output(z.object({ picture: fetchedPicture.extend({ by: photoCredit }).nullable() })),
});

export const photoRoute = "/photos";
/** Where Loom has the small picture of one that was found. */
export const photoUrl = (id: number): string => `${photoRoute}/${id}`;
