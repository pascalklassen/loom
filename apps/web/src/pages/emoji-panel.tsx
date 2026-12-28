// Emoji to pick an icon from, with a field that narrows them by name.

import { Button } from "@loom/ui/components/button";
import { Input } from "@loom/ui/components/input";
import { useState } from "react";

/** Each with the words it is found by; the first ones are its name. */
const emoji: readonly (readonly [sign: string, words: string])[] = [
  ["💡", "light bulb, idea, tip"],
  ["📌", "pin, important"],
  ["⚠️", "warning, careful"],
  ["❗", "exclamation mark, important"],
  ["❓", "question mark"],
  ["ℹ️", "information, note"],
  ["✅", "check mark, done"],
  ["❌", "cross mark, no, wrong"],
  ["🚫", "prohibited, stop, no"],
  ["🔥", "fire, hot, urgent"],
  ["⭐", "star, favourite"],
  ["❤️", "heart, love"],
  ["👍", "thumbs up, good, yes"],
  ["👎", "thumbs down, bad, no"],
  ["👀", "eyes, look"],
  ["🙏", "folded hands, thanks, please"],
  ["🎉", "party popper, celebration"],
  ["🎯", "target, goal"],
  ["🏁", "chequered flag, finish"],
  ["🚩", "red flag, risk"],
  ["🚧", "construction, in progress"],
  ["🚀", "rocket, launch, ship"],
  ["🐛", "bug, error"],
  ["🔧", "wrench, fix, tool"],
  ["⚙️", "gear, settings"],
  ["🔒", "lock, private, secret"],
  ["🔑", "key"],
  ["🔗", "link, chain"],
  ["🔍", "magnifying glass, search"],
  ["🧪", "test tube, experiment"],
  ["📝", "memo, note, write"],
  ["📖", "book, read"],
  ["📎", "paper clip, attachment"],
  ["📅", "calendar, date"],
  ["⏰", "alarm clock, time, reminder"],
  ["⏳", "hourglass, waiting"],
  ["📈", "chart going up, growth"],
  ["📉", "chart going down, loss"],
  ["💬", "speech bubble, comment, quote"],
  ["📣", "megaphone, news"],
  ["📞", "telephone, call"],
  ["✉️", "envelope, mail"],
  ["💰", "money bag, cost"],
  ["🛒", "shopping cart, buy"],
  ["🏠", "house, home"],
  ["✈️", "aeroplane, travel, flight"],
  ["🚗", "car, drive"],
  ["🍽️", "plate with cutlery, food, eat"],
  ["☕", "hot drink, coffee, break"],
  ["🌱", "seedling, plant, garden"],
  ["☀️", "sun, weather"],
  ["🌙", "moon, night"],
  ["🎵", "musical note, song"],
  ["📷", "camera, photo"],
  ["💻", "laptop, computer"],
  ["🧠", "brain, think, remember"],
];

export function EmojiPanel({ onPick }: { onPick: (emoji: string) => void }) {
  const [typed, setTyped] = useState("");
  const asked = typed.trim().toLowerCase();
  const found = emoji.filter(([, words]) => words.includes(asked));
  return (
    <div className="flex w-82 max-w-full flex-col gap-2">
      <Input
        autoFocus
        aria-label="Search icons"
        placeholder="Search"
        value={typed}
        onChange={(event) => setTyped(event.target.value)}
        onKeyDown={(event) => {
          if (event.key !== "Enter" || !found[0]) return;
          event.preventDefault();
          onPick(found[0][0]);
        }}
      />
      {found.length > 0 ? (
        <div className="grid max-h-56 grid-cols-8 overflow-y-auto touch:grid-cols-6">
          {found.map(([sign, words]) => (
            <Button
              key={sign}
              variant="ghost"
              size="icon"
              className="w-full"
              aria-label={words.split(",")[0]}
              onClick={() => onPick(sign)}
            >
              <span aria-hidden className="text-document">
                {sign}
              </span>
            </Button>
          ))}
        </div>
      ) : (
        <p role="status" className="px-2 py-1 text-row text-muted-foreground">
          No icon by that name.
        </p>
      )}
    </div>
  );
}
