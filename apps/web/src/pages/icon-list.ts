// Loom's own icons to pick from, in their categories, with their words. Loaded once somebody
// picks one (icons-loaded.ts).

import { drawnIcon, iconCategories, type IconCategory } from "@loom/contract";
import { spoken, t, type Language } from "@loom/language";
import { iconWords } from "@loom/language/icons";
import { toList, type Section } from "./icon-words.ts";

/** The icon that stands for each. */
const signs: Record<IconCategory, string> = {
  social: "sentiment_satisfied",
  activities: "sports_soccer",
  travel: "local_cafe",
  transit: "directions_car",
  maps: "location_on",
  household: "chair",
  business: "payments",
  communicate: "chat_bubble",
  images: "photo_camera",
  media: "play_circle",
  text: "description",
  actions: "task_alt",
  interface: "arrow_forward",
  hardware: "computer",
  smartHome: "stadia_controller",
  system: "wifi",
  privacy: "shield",
};

let last: { language: Language; sections: readonly Section[] } | null = null;

/** The same until another language is spoken. */
export function iconSections(): readonly Section[] {
  if (last?.language !== spoken()) {
    const sections = iconCategories.map(({ category, names }) => ({
      key: category,
      name: t(`iconCategories.${category}`),
      sign: signs[category],
      listed: names.map((name, place) => {
        const { called, others } = iconWords(name);
        return { ...toList(name, called, others), after: place / names.length };
      }),
    }));
    last = { language: spoken(), sections };
  }
  return last.sections;
}

/** An icon where only words can stand: the emoji, or what one of Loom's own is called. */
export function iconInWords(icon: string): string {
  const drawn = drawnIcon(icon);
  return drawn ? iconWords(drawn.name).called : icon;
}
