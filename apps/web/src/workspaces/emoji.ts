// The emoji New Workspace offers for a name: by the button, or by typing
// `:` and a shortcode. A short list of the ones that mark a kind of change.

export interface Emoji {
  /** Its shortcode, without the colons. */
  code: string;
  char: string;
}

export const emoji: readonly Emoji[] = [
  { code: "bug", char: "🐛" },
  { code: "sparkles", char: "✨" },
  { code: "rocket", char: "🚀" },
  { code: "fire", char: "🔥" },
  { code: "wrench", char: "🔧" },
  { code: "hammer", char: "🔨" },
  { code: "lipstick", char: "💄" },
  { code: "art", char: "🎨" },
  { code: "zap", char: "⚡" },
  { code: "lock", char: "🔒" },
  { code: "memo", char: "📝" },
  { code: "books", char: "📚" },
  { code: "white_check_mark", char: "✅" },
  { code: "test_tube", char: "🧪" },
  { code: "recycle", char: "♻️" },
  { code: "truck", char: "🚚" },
  { code: "package", char: "📦" },
  { code: "construction", char: "🚧" },
  { code: "ambulance", char: "🚑" },
  { code: "boom", char: "💥" },
  { code: "lightbulb", char: "💡" },
  { code: "mag", char: "🔍" },
  { code: "globe", char: "🌐" },
  { code: "iphone", char: "📱" },
  { code: "chart", char: "📈" },
  { code: "wastebasket", char: "🗑️" },
  { code: "seedling", char: "🌱" },
  { code: "tada", char: "🎉" },
  { code: "eyes", char: "👀" },
  { code: "thinking", char: "🤔" },
];

/** The `:code` being typed at the end of `text`, if any (two letters at least). */
export function typedShortcode(text: string): string | null {
  const match = /(?:^|\s):([a-z_]{2,})$/.exec(text);
  return match ? match[1]! : null;
}

/** The emoji whose shortcode starts with `code`, at most `limit`. */
export function emojiFor(code: string, limit = 6): Emoji[] {
  return emoji.filter((each) => each.code.startsWith(code)).slice(0, limit);
}

/** `text` with the `:code` at its end replaced by `char`. */
export function withEmoji(text: string, char: string): string {
  return text.replace(/:([a-z_]{2,})$/, char);
}
