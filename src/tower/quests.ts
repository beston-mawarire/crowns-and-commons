// Tower Raid, shared rules: quests. A quest giver waits in a side room on some floors and asks
// something of the party. This file holds what each quest asks and pays, and the words the giver says.
// The World (sim.ts) keeps the state and does the paying.

/** The quests a giver can offer, and the two return visits ("Back") that pay off an earlier one. */
export type QuestKind = "potions" | "escort" | "adventurer" | "hunter" | "faith" | "advBack" | "hunterBack";

/** Every number that tunes a quest. */
export const QUEST = {
  /** How often a floor from the second up has a quest room. The second and fourth floors of a level always try. */
  chance: 0.5,
  /** How near the giver you must stand to talk. */
  reach: 2.6,
  /** The wounded party asks for this many health potions, plus one for each player. */
  potions: { base: 2, perPlayer: 1 },
  /**
   * The escort: its health (grows with the party), walking speed, how far behind it follows, and how enemies
   * that go for it bite. `share` is the part of the enemies that hurt by touch that go for it and not for you. It mends a
   * little after each fight. It pays gold and a piece of Rare gear or better.
   */
  escort: { hp: 160, speed: 4.8, follow: 1.8, reach: 1.3, bite: 3, every: 1.2, share: 0.4, mend: 20, gold: 40, goldPerFloor: 8, lift: 3.5 },
  /** The solo adventurer asks for gold three times, once for each piece of gear. `luck` is the chance they live. */
  adventurer: { cost: 30, costPerFloor: 4, luck: 0.5 },
  /** The hunter wants this many tusks from elites and champions, and pays gold (a Ranger gets a Legendary bow). */
  hunter: { tusks: 3, gold: 120, goldPerFloor: 10 },
  /** The test of faith: no health potions for this many floors. A Monk's abilities then hit this much harder; others get gold. */
  faith: { floors: 2, bonus: 25, gold: 80 },
};

/** A quest as browsers see it. */
export interface QuestView {
  kind: QuestKind;
  x: number; y: number; room: number;
  /** Which of the escort's three stories this is. */
  story: number;
  accepted: boolean; done: boolean; failed: boolean;
  /** Potions given or pieces paid for so far, and how many are asked. */
  given: number; need: number;
  /** Gold for one piece of the adventurer's gear. */
  cost: number;
  /** The returning adventurer: did they make it? */
  alive: boolean;
}

/** What the party carries from floor to floor for its quests. */
export interface QuestRun {
  /** The hunter's quest: 0 not met, 1 hunting, 2 paid. */
  hunter: number;
  tusks: number;
  /** The floor on which the party bought the adventurer's gear (0: never), and whether they have been found again. */
  adv: number;
  advDone: boolean;
  /** The test of faith: the floor it ends on, and whether a potion broke it. Null when no test is running. */
  faith: { until: number; broken: boolean } | null;
  faithDone: boolean;
  /** The last new quest offered, so the same one does not come twice running. */
  last: QuestKind | "";
}
export const noQuestRun = (): QuestRun => ({ hunter: 0, tusks: 0, adv: 0, advDone: false, faith: null, faithDone: false, last: "" });

/** The escort's three stories: who they are and what they say. */
export const ESCORTS: { name: string; sprite: string; ask: string; thanks: string }[] = [
  { name: "Lost Squire", sprite: "knight_f", ask: "I lost my party two rooms back. Take me to the lift and I will make it worth your while.", thanks: "The lift! I can find them from here. Take this, with my thanks." },
  { name: "Lost Child", sprite: "dwarf_f", ask: "I can't find my mum and dad. They said to wait at the lift. Will you take me there?", thanks: "They're here! Thank you! Dad says this is for you." },
  { name: "Lone Climber", sprite: "elf_m", ask: "I came to climb this tower alone, and I am not too proud to say I need help. Get me to the lift.", thanks: "I'll take it from here. You earned this." },
];

/** Who a quest giver is: the name over their head and the picture used for them. */
export function questWho(q: QuestView): { name: string; sprite: string } {
  if (q.kind === "escort") return ESCORTS[q.story % ESCORTS.length];
  if (q.kind === "potions") return { name: "Wounded Healer", sprite: "doc" };
  if (q.kind === "adventurer" || q.kind === "advBack") return { name: "Solo Adventurer", sprite: "lizard_f" };
  if (q.kind === "hunter" || q.kind === "hunterBack") return { name: "Tower Hunter", sprite: "dwarf_m" };
  return { name: "Old Monk", sprite: "wizzard_f" };
}

/**
 * What the giver says now, and the one thing you can do about it (`button`, or none).
 * `gold` and `potions` are the asking player's own.
 */
export function questSay(q: QuestView, run: QuestRun, floorNo: number, has: { gold: number; potions: number; monk: boolean }): { lines: string[]; button: string; ok: boolean } {
  const no = { button: "", ok: false };
  if (q.kind === "potions") {
    if (q.done) return { lines: ["That will keep them alive. Thank you. Take one of our finds."], ...no };
    return { lines: ["My party is badly hurt. Please, can you spare health potions? I will give each of you one of our finds.", `Potions given: ${q.given} of ${q.need}.`], button: "Give a health potion", ok: has.potions > 0 };
  }
  if (q.kind === "escort") {
    const e = ESCORTS[q.story % ESCORTS.length];
    if (q.done) return { lines: [e.thanks], ...no };
    if (q.failed) return { lines: ["They did not make it."], ...no };
    if (q.accepted) return { lines: ["Lead on. I will stay in the middle of the room when a fight starts. Keep them off me!"], ...no };
    return { lines: [e.ask, "They follow you through every room. In a fight they sit in the middle and enemies go for them. Reach the lift with them alive."], button: "Take them with you", ok: true };
  }
  if (q.kind === "adventurer") {
    if (q.done) return { lines: ["A weapon, a shield and armour! I will not forget this. If I find riches higher up, half are yours."], ...no };
    const piece = ["a weapon", "an offhand", "armour"][Math.min(2, q.given)];
    return { lines: ["I am climbing alone and I have nothing. Help me buy gear and I will share what I find higher up.", `Next: ${piece}, ${q.cost} gold. Bought: ${q.given} of 3.`], button: `Pay ${q.cost} gold`, ok: has.gold >= q.cost };
  }
  if (q.kind === "advBack") {
    if (!q.alive) return { lines: ["It is the adventurer you helped. The tower was too much for them.", q.done ? "There is nothing here for you." : "They try to speak, and cannot."], button: q.done ? "" : "Stay with them", ok: true };
    return q.done ? { lines: ["Climb well, friends."], ...no } : { lines: ["You! I told you I would share. Look what I found up here. One each."], button: "Take your share", ok: true };
  }
  if (q.kind === "hunter") {
    if (q.accepted) return { lines: [`Bring me ${QUEST.hunter.tusks} tusks from elites and champions. I will be waiting higher up.`, `Tusks: ${run.tusks} of ${QUEST.hunter.tusks}.`], ...no };
    return { lines: [`I hunt the big ones. Bring me ${QUEST.hunter.tusks} tusks from elites and champions and I will pay well: gold, or a Legendary bow for a Ranger.`], button: "Take the hunt", ok: true };
  }
  if (q.kind === "hunterBack") {
    if (q.done) return { lines: ["Fine tusks. A pleasure."], ...no };
    return { lines: [run.tusks >= QUEST.hunter.tusks ? "You have them! Hand them over and take your pay." : "Not enough yet. Elites and champions carry them.", `Tusks: ${run.tusks} of ${QUEST.hunter.tusks}.`], button: "Hand over the tusks", ok: run.tusks >= QUEST.hunter.tusks };
  }
  if (run.faithDone) return { lines: ["Your faith held. Go with my blessing."], ...no };
  if (run.faith) return { lines: [run.faith.broken ? "A potion was drunk. The test is over." : `No health potions until floor ${run.faith.until}. Hold fast.`], ...no };
  return { lines: [`A test of faith. For ${QUEST.faith.floors} floors, nobody in your party drinks a health potion.`, `Pass, and every Monk's abilities hit ${QUEST.faith.bonus}% harder for the rest of the climb. The others get gold.`, floorNo ? `It ends when you reach floor ${floorNo + QUEST.faith.floors}.` : ""], button: has.monk ? "Take the test" : "", ok: has.monk };
}
