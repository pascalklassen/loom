// Loom's own icons to pick from, all of Lucide's in its categories, with their words. Loaded
// once somebody picks one (icons-loaded.ts).

import { drawnIcon } from "@loom/contract";
import { spoken, t, type Language } from "@loom/language";
import { iconWords } from "@loom/language/icons";
import { toList, type Section } from "./icon-words.ts";
import { lucideCategories } from "./lucide-categories.ts";

type Category = keyof typeof lucideCategories;

/** In the order they are shown, each with its sign: what a Page is about, then what is on a screen. */
const categories: Record<Category, string> = {
  people: "person",
  account: "user",
  emoji: "face-slightly-smiling",
  animals: "paw-print",
  nature: "leaf",
  weather: "cloud-sun",
  sustainability: "recycle",
  "food-beverage": "utensils",
  home: "sofa",
  buildings: "building",
  travel: "luggage",
  transportation: "car",
  navigation: "map",
  logistics: "package",
  sports: "dumbbell",
  gaming: "gamepad-2",
  multimedia: "circle-play",
  photography: "camera",
  design: "palette",
  education: "graduation-cap",
  science: "flask-conical",
  medical: "heart-pulse",
  time: "clock",
  mail: "mail",
  communication: "message-circle",
  social: "thumbs-up",
  notifications: "bell",
  files: "folder",
  finance: "coins",
  shopping: "shopping-cart",
  charts: "chart-pie",
  math: "calculator",
  tools: "wrench",
  devices: "laptop",
  connectivity: "wifi",
  ai: "sparkles",
  security: "shield",
  development: "code",
  accessibility: "person-wheelchair-mobility",
  shapes: "shapes",
  "letters-digits": "letter-a",
  arrows: "arrow-right",
  cursors: "mouse-pointer",
  text: "type",
  layout: "layout-dashboard",
};

let last: { language: Language; sections: readonly Section[] } | null = null;

/** The same until another language is spoken. */
export function iconSections(): readonly Section[] {
  if (last?.language !== spoken()) {
    const all = new Map(
      [...new Set(Object.values(lucideCategories).flatMap(namesIn))].map((name) => {
        const { called, others } = iconWords(name);
        return [name, toList(name, called, others)];
      }),
    );
    const sections = (Object.keys(categories) as Category[]).map((category) => ({
      key: category,
      name: t(`iconCategories.${category}`),
      sign: categories[category],
      listed: namesIn(lucideCategories[category]).map((name) => all.get(name)!),
    }));
    last = { language: spoken(), sections };
  }
  return last.sections;
}

const namesIn = (listed: string) => listed.trim().split(/\s+/);

/** An icon where only words can stand: the emoji, or what one of Loom's own is called. */
export function iconInWords(icon: string): string {
  const drawn = drawnIcon(icon);
  return drawn ? iconWords(drawn.name).called : icon;
}
