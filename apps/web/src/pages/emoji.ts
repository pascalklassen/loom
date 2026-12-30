// The emoji a Page's icon is picked from, each with the words it is found by. The
// first word is its name to a screen reader.

import { fold, holdsEvery, searchWords } from "@loom/contract";

export interface Emoji {
  sign: string;
  words: string;
}

const listed = `
📄 page document paper|📝 note memo write plan|📋 clipboard list|📌 pin|📍 place location|📎 paperclip attach|🔖 bookmark|🏷️ label tag price|📚 books library reading|📖 book open reading|📓 notebook journal|📔 diary journal|📒 ledger accounts|📰 newspaper news|🗞️ news paper|📜 scroll contract history|📃 letter page|🧾 receipt taxes bill
📁 folder|📂 folder open|🗂️ files dividers database|🗃️ card box archive|🗄️ cabinet archive files|🗑️ bin trash|📦 package box parcel|📫 mailbox post|✉️ envelope letter mail|📧 email mail|📨 incoming mail|📤 outbox send|📥 inbox receive
🗓️ calendar month plan|📅 date calendar day|📆 day calendar|⏰ alarm clock morning|⏳ hourglass waiting time|⌛ time over|⏱️ stopwatch time|🕰️ clock time|✅ done check tick|☑️ checkbox task|✔️ tick check|❌ cross no wrong|❓ question|❗ important exclamation|⚠️ warning careful|🚫 forbidden no|⛔ stop no entry|🚧 construction in progress|♻️ recycle reuse|🔁 repeat again|🔄 refresh sync
🎯 target goal|🧭 compass direction|🗺️ map travel|🏁 finish flag race|🚩 flag red|🏆 trophy win|🥇 medal first|🎖️ award|💡 idea light bulb|✨ sparkles new|⭐ star favorite|🌟 star bright|🔥 fire hot|⚡ lightning fast energy|💥 bang boom|💯 hundred full|🎉 party celebration|🎊 confetti party|🎁 present gift|🎈 balloon birthday|🎂 cake birthday
❤️ heart love|🧡 heart orange|💛 heart yellow|💚 heart green|💙 heart blue|💜 heart purple|🖤 heart black|🤍 heart white|💔 heart broken|🔴 circle red|🟠 circle orange|🟡 circle yellow|🟢 circle green|🔵 circle blue|🟣 circle purple|⚫ circle black|⚪ circle white
💻 laptop computer|🖥️ computer desktop screen|⌨️ keyboard typing|🖱️ mouse computer|🖨️ printer|📱 phone mobile|☎️ telephone call|🔌 plug power|🔋 battery power|💾 disk save|💿 disc|📡 antenna satellite|🛰️ satellite space|🤖 robot agent|👾 game monster|🎮 game controller|🕹️ joystick game|🐞 bug ladybird|🐛 caterpillar bug|🧪 test tube experiment|🧬 dna biology|🔬 microscope science|🔭 telescope astronomy|⚗️ chemistry experiment|🧮 abacus count maths|🌐 globe web internet
🔧 wrench tool|🔨 hammer tool|🛠️ tools repair build|⚒️ hammers work|🧰 toolbox|⚙️ gear settings|🔩 bolt screw|⛓️ chain link|🔗 link|🧲 magnet|🪛 screwdriver|🪚 saw wood|🧱 brick wall|🪜 ladder|🔒 lock private|🔓 unlock open|🔐 lock key secure|🔑 key|🛡️ shield security|🔎 search find|🔍 magnifier search
💬 speech chat talk|💭 thought think|🗨️ comment speech|📣 megaphone announce|📢 loudspeaker announce|🔔 bell notification|🔕 bell off quiet|👋 wave hello|👍 thumbs up yes|👎 thumbs down no|👏 applause clap|🙌 hands celebrate|🙏 thanks please|🤝 handshake deal|💪 strong arm|✍️ writing hand|👀 eyes look|🧠 brain mind|👤 person profile|👥 people team|👪 family|🧑‍💻 developer programmer|🧑‍🏫 teacher|🧑‍🍳 cook chef|🧑‍🌾 farmer gardener|🧑‍🎨 artist|🧑‍🚀 astronaut|👶 baby child
🙂 smile happy|😀 grin happy|😂 laughing tears|😍 in love|😎 cool sunglasses|🤔 thinking|😴 sleep tired|😢 sad cry|😡 angry|🤯 mind blown|🥳 party face|👻 ghost|💀 skull|👽 alien
🏠 house home|🏡 home garden house|🏢 office building|🏭 factory|🏫 school|🏥 hospital|🏦 bank|🏪 shop store|🏛️ museum government|🏰 castle|⛪ church|⛺ tent camping|🏕️ camping|🏖️ beach holiday|🏝️ island|🏔️ mountain|🌆 city evening|🛋️ sofa living room|🛏️ bed sleep|🚪 door|🪟 window|🚿 shower|🛁 bath|🚽 toilet|🧹 broom clean|🧺 laundry basket|🧼 soap wash|🪴 plant pot|🕯️ candle
🌱 seedling garden plant|🌿 herb leaf|🍀 clover luck|🌳 tree|🌲 fir tree forest|🌴 palm tree|🌵 cactus|🌾 grain field|🌷 tulip flower|🌹 rose flower|🌻 sunflower|🌸 blossom spring|🍂 autumn leaves|🍁 maple leaf|🍄 mushroom|☀️ sun weather|🌤️ sun cloud weather|☁️ cloud weather|🌧️ rain weather|⛈️ storm thunder|❄️ snow winter|⛄ snowman winter|🌈 rainbow|🌙 moon night|🌍 earth world|🪐 planet space|🌊 wave sea water|💧 drop water|☔ umbrella rain
🐈 cat|🐕 dog|🐁 mouse animal|🐇 rabbit|🦊 fox|🐻 bear|🐼 panda|🦁 lion|🐯 tiger|🐮 cow|🐷 pig|🐸 frog|🐵 monkey|🐔 chicken|🐧 penguin|🐦 bird|🦉 owl|🦋 butterfly|🐝 bee|🐜 ant|🕷️ spider|🐢 turtle|🐍 snake|🐙 octopus|🐟 fish|🐬 dolphin|🐳 whale|🐎 horse|🦄 unicorn|🐘 elephant|🐾 paws pet
☕ coffee|🍵 tea|🍺 beer|🍷 wine|🍹 cocktail drink|🥤 drink cup|🍼 bottle baby|🍽️ plate dinner restaurant|🍳 egg cooking pan|🍲 soup food recipe|🍝 pasta spaghetti|🍕 pizza|🍔 burger|🌮 taco|🥗 salad|🍣 sushi|🍞 bread bake|🥐 croissant breakfast|🧀 cheese|🍰 cake|🍪 biscuit cookie|🍫 chocolate|🍦 ice cream|🍎 apple fruit|🍌 banana|🍓 strawberry|🍇 grapes|🍋 lemon|🍅 tomato|🥕 carrot vegetable|🌽 maize corn|🥔 potato|🌶️ chilli hot|🧄 garlic|🫘 beans|🥦 broccoli
🚀 rocket start launch|✈️ plane flight trip|🚁 helicopter|🚂 locomotive train|🚆 train|🚇 underground metro|🚌 bus|🚗 car|🚕 taxi|🚚 lorry truck delivery|🚜 tractor|🚲 bike bicycle|🛵 scooter|🏍️ motorbike|🚢 ship release|⛵ sailing boat|⚓ anchor|🧳 suitcase luggage|🎫 ticket|🛂 passport|⛽ fuel petrol|🚦 traffic lights
⚽ football|🏀 basketball|🎾 tennis|🏐 volleyball|🏓 table tennis|🏸 badminton|🥊 boxing|🏃 running sport|🚴 cycling|🏊 swimming|🧗 climbing|🥾 hiking boot|⛷️ skiing|🏋️ weights gym|🧘 yoga calm|🎲 dice game|♟️ chess|🧩 puzzle|🃏 cards joker|🎨 paint color colour art|🖌️ brush paint|🖍️ crayon draw|✏️ pencil write|🖊️ pen write|📐 set square design|📏 ruler measure|✂️ scissors cut|🧵 thread loom sewing|🧶 yarn knitting|📷 camera photo|🎥 film camera|🎬 clapper film|📺 television|🎤 microphone sing|🎧 headphones music|🎵 music note|🎸 guitar|🎹 piano|🥁 drum|🎻 violin|🎭 theatre
💰 money bag|💶 euro money|💵 dollar money|💳 card payment bank|🪙 coin money|💎 diamond gem|📈 chart up growth|📉 chart down|📊 bar chart statistics|⚖️ scales law balance|💼 briefcase work|👔 shirt tie work|🎓 graduation study|🛒 shopping trolley|🛍️ shopping bags|👕 clothes shirt|👟 shoe trainers|👓 glasses|⌚ watch|💍 ring wedding|🩺 stethoscope doctor health|💊 pill medicine|💉 injection vaccine|🩹 plaster wound|🦷 tooth dentist|♿ wheelchair access|🧯 fire extinguisher|🔮 crystal ball future|🧿 amulet eye|🏳️‍🌈 rainbow flag pride|🇪🇺 europe flag|🇩🇪 germany flag|🇦🇹 austria flag|🇨🇭 switzerland flag|🇬🇧 united kingdom flag|🇺🇸 united states flag|🇫🇷 france flag|🇮🇹 italy flag|🇪🇸 spain flag
`;

export const emoji: readonly Emoji[] = listed
  .trim()
  .split(/[|\n]/)
  .map((entry) => {
    const space = entry.indexOf(" ");
    return { sign: entry.slice(0, space), words: entry.slice(space + 1) };
  });

/** The emoji whose words hold everything typed, those a word of which starts with it first. */
export function emojiNamed(typed: string): readonly Emoji[] {
  const search = fold(typed).trim();
  if (search === "") return emoji;
  const searched = searchWords(typed);
  const found = emoji.filter(({ words }) => holdsEvery(words, searched));
  const starts = ({ words }: Emoji) => ` ${words}`.includes(` ${search}`);
  return [...found.filter(starts), ...found.filter((each) => !starts(each))];
}
