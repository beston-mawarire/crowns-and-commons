// Kingbreaker: everything that is written rather than calculated. The court cards, the
// factions that share the land, the crises, the rulers' traits and their secret goals.
//
// Effects are written as short codes so a card can be read (and rebalanced) at a glance:
//   T A P N            Treasury, Army, People, Nobles:      "T-8 P+6"
//   fav:<faction>      how much that faction likes you:     "fav:temple+2"
//   pow:<faction>      how strong that faction is:          "pow:cult-1"
//   help               a hand against the crisis:           "help+1"
//   threat             makes the crisis worse:              "threat+4"
//   G W                Grain and timber in the stores:      "G+8 W-5"
//   nbr:<bar or good>  the same, for every ruler whose land touches yours:   "nbr:G-4"
//   all:<bar or good>  the same, for every other ruler:                      "all:T+3"
// A faction code does nothing in a game that faction is not part of.

export type Meter = "t" | "a" | "p" | "n";

export const METERS: { id: Meter; name: string; low: string; high: string; lowThem: string; highThem: string }[] = [
  { id: "t", name: "Treasury",
    low: "The crown is bankrupt. Your creditors take the castle, and the throne with it.",
    high: "Your gold is the talk of the land. Your own lords decide it would be safer in their hands, and so would the throne.",
    lowThem: "The crown was bankrupt, and the creditors took the castle.",
    highThem: "There was so much gold in the vault that the lords took it, and the throne with it." },
  { id: "a", name: "Army",
    low: "You have no army left. A neighbour's soldiers walk in through the open gates.",
    high: "The army is stronger than the crown. Your generals thank you for your service and take over.",
    lowThem: "There was no army left to guard the gates.",
    highThem: "The army grew stronger than the crown, and the generals took over." },
  { id: "p", name: "People",
    low: "The people have had enough. The mob breaks down the palace doors.",
    high: "The people love their freedom more than their ruler. They cheer you as they vote the crown away.",
    lowThem: "The people had had enough, and the mob broke down the palace doors.",
    highThem: "The people grew so bold that they voted the crown away." },
  { id: "n", name: "Nobles",
    low: "The lords have turned on you. A knife in the night ends your reign.",
    high: "The lords now run everything. You are locked in a tower as their puppet.",
    lowThem: "The lords turned on the crown. It ended with a knife in the night.",
    highThem: "The lords took over everything, and keep the crown locked in a tower." },
];

export type Stock = "g" | "w";
/** Something that can go up or down: one of the four bars, or one of the two stores. */
export type Amounts = Partial<Record<Meter | Stock, number>>;

export interface Effects {
  m: Partial<Record<Meter, number>>;
  /** Grain and timber. */
  s: Partial<Record<Stock, number>>;
  /** What it does to the rulers next door, and to every other ruler. */
  nbr: Amounts;
  all: Amounts;
  fav: Record<string, number>;
  pow: Record<string, number>;
  help: number;
  threat: number;
}

export interface Out {
  say: string;
  e: Effects;
}

export interface Choice {
  label: string;
  /** For a gamble: the chance, out of 100, that it goes well. */
  odds?: number;
  win: Out;
  lose?: Out;
}

export interface Card {
  /** Only dealt to a ruler whose earlier choices set this up. */
  needs?: string;
  /** Only dealt to a ruler who holds land of this kind. */
  terrain?: "farm" | "forest" | "hills";
  id: string;
  /** The few words on the face of the card. */
  title: string;
  text: string;
  choices: Choice[];
  /** Only dealt when this faction is in the game. */
  faction?: string;
  /** Only dealt to a ruler with this trait. */
  trait?: string;
  /** Only dealt during this crisis. */
  crisis?: string;
}

export function fx(code: string): Effects {
  const e: Effects = { m: {}, s: {}, nbr: {}, all: {}, fav: {}, pow: {}, help: 0, threat: 0 };
  const put = (into: Amounts, letter: string, n: number) => {
    if (!/^[TAPNGW]$/.test(letter)) throw new Error(`Bad effect in "${code}"`);
    into[letter.toLowerCase() as Meter | Stock] = n;
  };
  for (const token of code.split(/\s+/).filter(Boolean)) {
    const hit = token.match(/^([A-Za-z:]+)([+-]\d+)$/);
    if (!hit) throw new Error(`Bad effect "${token}" in "${code}"`);
    const [, key, amount] = hit;
    const n = Number(amount);
    if (/^[TAPN]$/.test(key)) e.m[key.toLowerCase() as Meter] = n;
    else if (/^[GW]$/.test(key)) e.s[key.toLowerCase() as Stock] = n;
    else if (key.startsWith("nbr:")) put(e.nbr, key.slice(4), n);
    else if (key.startsWith("all:")) put(e.all, key.slice(4), n);
    else if (key.startsWith("fav:")) e.fav[key.slice(4)] = n;
    else if (key.startsWith("pow:")) e.pow[key.slice(4)] = n;
    else if (key === "help") e.help = n;
    else if (key === "threat") e.threat = n;
    else throw new Error(`Bad effect "${token}" in "${code}"`);
  }
  return e;
}

/** A choice with one certain outcome. */
const pick = (label: string, say: string, code: string): Choice => ({ label, win: { say, e: fx(code) } });
/** A gamble: hidden dice decide between two outcomes. */
const risk = (label: string, odds: number, win: [string, string], lose: [string, string]): Choice => ({ label, odds, win: { say: win[0], e: fx(win[1]) }, lose: { say: lose[0], e: fx(lose[1]) } });
const card = (id: string, title: string, text: string, choices: Choice[], extra: Partial<Card> = {}): Card => ({ id, title, text, choices, ...extra });

// ---------------------------------------------------------------- court cards

export const CARDS: Card[] = [
  card("plague-ship", "The plague ship", "A ship full of sick sailors asks to dock. Its hold is full of silk.", [
    pick("Turn it away", "The ship drifts off into the fog. Some call you heartless.", "P-5 N+3"),
    pick("Let them in and treat the sick", "Your healers work day and night. The people remember it.", "T-8 P+9"),
    risk("Seize the cargo", 55, ["The silk sells well, and nobody falls ill.", "T+13 P-3"], ["The silk sells, but the sickness gets into the city.", "T+8 P-13 A-4"]),
  ]),
  card("tax-collector", "The tax collector", "Your tax collector says the coffers could be fuller. He has a plan.", [
    pick("Tax the lords", "The lords pay up, slowly and angrily.", "T+10 N-9"),
    pick("Tax the common folk", "The villages pay. They have less to eat this winter.", "T+9 P-8"),
    pick("Lower taxes for a season", "There is dancing in the streets, and less gold in the vault.", "T-8 P+7 N+2"),
  ]),
  card("parade", "The parade", "Your general wants new armour for the troops, and a grand parade to show it off.", [
    pick("Pay for all of it", "The army marches through the capital, shining.", "T-10 A+10"),
    pick("Armour, but no parade", "The soldiers are better equipped, if a little bored.", "T-5 A+5"),
    pick("Refuse", "The soldiers grumble in their rusty mail.", "A-7 T+2"),
  ]),
  card("harvest", "The harvest", "The harvest is good. The villages ask for a festival.", [
    pick("Throw a great feast for everyone", "It lasts three days. Nobody can remember the third.", "T-8 P+10"),
    pick("A feast for the lords only", "The lords toast your name. The villages hear the music from outside.", "T-5 N+8 P-4"),
    pick("Store the grain instead", "The granaries are full. The villages are quiet.", "T+5 P-5"),
  ]),
  card("duel", "The duel", "Two noble houses want to settle a feud with a duel in your great hall.", [
    risk("Allow it", 50, ["A clean fight. The court is thrilled.", "N+8"], ["A lord's son dies on your floor. His house blames you.", "N-10 A-2"]),
    pick("Forbid it", "The lords sulk. The servants are relieved.", "N-5 P+3"),
    pick("Fine them both for disturbing the peace", "They pay, and agree on one thing: they dislike you.", "T+7 N-6"),
  ]),
  card("deserters", "The deserters", "Forty soldiers ran from their post. They have been caught.", [
    pick("Hang them", "Nobody else runs. The villages they came from go silent.", "A+6 P-7"),
    pick("Forgive them", "The people call you kind. The officers call you soft.", "A-6 P+6"),
    pick("Put them to work on the roads", "The roads improve. So does trade.", "A-2 T+5"),
  ]),
  card("dragon-egg", "The dragon egg", "A hunter brings you a warm, heavy egg. He swears it came from a dragon's nest.", [
    risk("Buy it and keep it warm", 40, ["It hatches. A dragon in your colours is worth a thousand spears.", "T-8 A+14 P+4"], ["It was a painted goose egg. The court laughs for a week.", "T-8 N-6"]),
    pick("Sell it to the highest bidder", "A foreign collector pays a fortune. Your lords wanted it.", "T+9 N-3"),
    pick("Smash it", "The people sleep better. The hunter weeps.", "P+4 A-2"),
  ]),
  card("wedding", "The wedding", "Your cousin wants to marry a blacksmith's daughter.", [
    pick("Bless the marriage", "The whole city comes to the wedding. Most of the lords do not.", "P+9 N-8"),
    pick("Forbid it", "The court approves. The taverns sing sad songs about it.", "N+6 P-6"),
    pick("Bless it quietly, far from court", "A small wedding in a small town. Almost nobody is upset.", "P+3 N-2 T-3"),
  ]),
  card("road", "The stone road", "Engineers offer to build a stone road to the coast.", [
    pick("Build it", "Carts and soldiers both move faster now.", "T-11 P+5 A+4"),
    pick("Make the lords pay for it", "The road is built. The lords count what it cost them.", "N-9 P+6"),
    pick("Not this year", "The carts keep sinking in the mud.", "P-3"),
  ]),
  card("spy", "The spy", "Your guards have caught a foreign spy in the kitchens.", [
    pick("A public trial", "The crowd enjoys it. Your lords wonder who is next.", "P+5 N-4"),
    risk("Turn the spy to your side", 50, ["The spy now feeds lies to their old masters.", "A+6 N+5"], ["The spy escapes with your secrets.", "A-7 N-4"]),
    pick("Sell the spy back", "Gold changes hands at the border. Your captains think it shameful.", "T+9 A-3"),
  ]),
  card("flood", "The flood", "The river has burst its banks. Three villages are under water.", [
    pick("Send the soldiers to help", "The soldiers dig for a week. Some do not come back.", "A-6 P+9"),
    pick("Send gold", "The villages rebuild on higher ground.", "T-9 P+7"),
    pick("Pray and wait", "The water goes down in the end. The people do not forget.", "P-9"),
  ]),
  card("loan", "Lord Vance's loan", "Lord Vance offers the crown a large loan. He will want favours later.", [
    pick("Take it", "The vault fills. Lord Vance now sits closer to the throne.", "T+12 N+6 P-3"),
    pick("Refuse politely", "Lord Vance smiles thinly and leaves.", "N-4"),
    risk("Call it a gift and owe him nothing", 45, ["Vance is too proud to admit he was fooled.", "T+12 N-3"], ["Vance tells every lord in the land that you are a thief.", "T+6 N-12"]),
  ]),
  card("tournament", "The tournament", "The knights ask for a great tournament.", [
    pick("Hold it", "Lances break, banners fly, and the lords are happy.", "T-7 A+5 N+6"),
    risk("Hold it, and ride in it yourself", 50, ["You unhorse three knights. Songs are written.", "T-7 P+8 A+6 N+4"], ["You land in the mud in front of everyone.", "T-7 N-7 P-3"]),
    pick("Refuse", "The knights go home to sharpen their grudges.", "A-4 N-4 T+3"),
  ]),
  card("witch", "The witch", "The village of Hollow drags a woman before you. They say she is a witch.", [
    pick("Free her", "She thanks you. The village does not.", "P-6 N+2"),
    pick("Banish her", "The village is satisfied. She curses you from the road.", "P+4 A-2"),
    risk("Hire her as court healer", 55, ["Her medicines work wonders.", "P+7 A+4"], ["The court whispers that you are bewitched.", "N-9 P-4"]),
  ]),
  card("grain-trader", "The grain trader", "A grain trader offers to buy your winter stores at a very good price.", [
    pick("Sell it all", "The vault is full. The bread lines are long.", "T+11 P-8"),
    pick("Sell half", "A little gold, a little hunger.", "T+5 P-3"),
    pick("Refuse, and hand out extra bread", "The poor bless your name.", "T-4 P+7"),
  ]),
  card("fort", "The eastern fort", "Your scouts say the eastern fort is falling apart.", [
    pick("Rebuild it", "New walls, new towers, a new bill.", "T-10 A+9"),
    pick("Abandon it", "The garrison comes home. The border is open.", "A-8 T+4"),
    pick("Order the local lords to man it", "They obey. They do not enjoy it.", "N-7 A+6"),
  ]),
  card("minstrel", "The minstrel", "A minstrel is singing a very rude song about you in every tavern.", [
    pick("Jail him", "The song gets more popular.", "P-7 N+3"),
    pick("Laugh, and pay him to write a better one", "The new song is a hit. You come out of it rather well.", "T-5 P+7"),
    pick("Ignore it", "The lords hum it when they think you cannot hear.", "N-5"),
  ]),
  card("heir", "The heir", "Your council says it is time to name an heir.", [
    pick("The eldest, a soldier", "The army cheers. The court sighs.", "A+8 N-4"),
    pick("The clever one the court adores", "The lords are delighted. The barracks are not.", "N+8 A-5"),
    pick("Let the people cheer for their favourite", "The crowd chooses. The lords feel ignored.", "P+8 N-7"),
  ]),
  card("miners", "The miners", "The silver miners have stopped work. They want better pay.", [
    pick("Pay them", "The mines reopen. The miners drink to your health.", "T-8 P+8"),
    pick("Send in the soldiers", "The silver flows again. So did some blood.", "T+6 P-9 A-2"),
    pick("Replace them with prisoners", "The mines reopen. The lords like how cheap it is.", "T+4 P-5 N+3"),
  ]),
  card("prince", "The foreign prince", "A foreign prince arrives with gifts and a great many questions.", [
    pick("Welcome him with a feast", "He is charmed. So is your court.", "T-6 N+7"),
    pick("Take the gifts and send him home", "Rude, but profitable.", "T+8 N-5"),
    risk("Show him your army", 50, ["He leaves impressed, and a little afraid.", "A+7 N+3"], ["He counted your spears. Word spreads that you are weak.", "A-8"]),
  ]),
  card("debts", "Old debts", "The crown's old debts are due.", [
    pick("Pay in full", "The lenders bow very low.", "T-12 N+6"),
    pick("Pay half and promise the rest", "They take it. They will be back.", "T-6 N-3"),
    pick("Refuse to pay", "You keep your gold. Nobody will lend you a copper again.", "N-10 T+3"),
  ]),
  card("mercenaries", "The mercenaries", "A company of mercenaries offers you its swords.", [
    pick("Hire them", "Hard men, well paid.", "T-10 A+12"),
    pick("Send them away", "They leave. The villages breathe out.", "A-3 P+3"),
    risk("Force them to join for nothing", 50, ["They look at your army and decide to obey.", "A+9 N-2"], ["They burn a village on their way out.", "P-10 A-3"]),
  ]),
  card("poachers", "The poachers", "Starving villagers were caught hunting in the royal forest.", [
    pick("Punish them", "The lords' deer are safe.", "N+6 P-8"),
    pick("Pardon them", "The villagers go home. The lords complain.", "P+7 N-6"),
    pick("Open the forest to everyone this winter", "Nobody starves. The lords are furious.", "P+10 N-9 T-2"),
  ]),
  card("statue", "The statue", "An artist wants to build a giant statue of you.", [
    pick("Build it in gold", "It can be seen from the sea.", "T-12 N+6 P+3"),
    pick("Build it in stone", "A sensible statue. The pigeons like it.", "T-5 P+3"),
    pick("Refuse", "The artist builds one of your rival instead.", "N-4"),
  ]),
  card("army-pay", "Unpaid soldiers", "The army has not been paid in two months.", [
    pick("Pay them, with a bonus", "The barracks sing your name.", "T-11 A+9"),
    pick("Pay what is owed", "The soldiers take it without a word.", "T-6 A+3"),
    pick("Let them collect their pay from the villages", "The soldiers are paid. The villages are stripped.", "A+6 P-11"),
  ]),
  card("guilds", "The guilds", "The craft guilds ask for the right to run their own affairs.", [
    pick("Grant it", "The workshops hum. The lords have lost some power.", "P+8 N-7 T+3"),
    pick("Sell it to them", "The guilds pay dearly, and the lords still lose.", "T+9 N-6"),
    pick("Refuse", "The lords nod. The workshops are sullen.", "P-6 N+5"),
  ]),
  card("comet", "The red comet", "A red comet hangs over the capital. People are frightened.", [
    risk("Announce that it is a good sign", 55, ["The harvest comes in early. You look wise.", "P+8 N+3"], ["The market well runs dry the next day. Nobody believes you now.", "P-9"]),
    pick("Order prayers and fasting", "The city prays. Nothing much gets done.", "P+3 T-3 A-3"),
    pick("Tell everyone to get back to work", "They do, looking up nervously.", "P-5 T+5"),
  ]),
  card("knife", "The knife", "A knife was found in your bedroom. Someone at court wants you dead.", [
    pick("Purge the court", "Many are sent away. Some were even guilty.", "N-11 A+5"),
    pick("Double the guard", "You sleep a little better. It costs a lot.", "T-6 A+3"),
    risk("Set a trap", 50, ["You catch the plotter. The rest of the court falls in line.", "N+7 A+3"], ["The trap fails, and now you look afraid.", "N-6 P-4"]),
  ]),
  card("refugees", "The refugees", "Thousands of people fleeing a far-off war arrive at your border.", [
    pick("Let them in", "They are grateful, and hungry.", "P+6 T-7 N-3"),
    pick("Let in only the skilled", "You gain smiths and masons. The rest are turned back.", "T+4 P-4"),
    pick("Put spears in their hands", "Your army grows. They did not come here to fight.", "A+9 P-5 T-3"),
  ]),
  card("hunt", "The hunt", "The lords invite you on a week-long hunt.", [
    pick("Go", "A fine week. The work of the kingdom piles up.", "N+8 T-4 P-3"),
    pick("Send your regrets", "They hunt without you, and talk about you.", "N-6 T+2"),
    risk("Go, and talk about taxes by the fire", 50, ["After enough wine, they agree to pay more.", "T+10 N+3"], ["You have ruined the hunt.", "N-9"]),
  ]),
  card("toll", "The bridge toll", "A baron has put a toll on the only bridge to the capital.", [
    pick("Tear it down", "The carters cheer. The baron does not.", "P+7 N-8"),
    pick("Take a share of it", "Gold for you, gold for the baron, nothing for the carters.", "T+8 P-6"),
    pick("Let him be", "It is his bridge, after all.", "N+5 P-5"),
  ]),
  card("veterans", "Old soldiers", "Old soldiers are begging in the streets of the capital.", [
    pick("Give them land", "The army sees that you look after your own.", "T-7 A+7 N-3"),
    pick("A coin and a kind word", "It is better than nothing. Only just.", "A-3 P+2"),
    pick("Clear them off the streets", "The streets are tidy. The barracks are watching.", "A-7 N+4 P-3"),
  ]),
  card("fire", "The market fire", "A fire has destroyed the great market.", [
    pick("Rebuild it with the crown's gold", "The new market is better than the old one.", "T-11 P+9"),
    pick("Lend the traders money, at interest", "They rebuild, and they owe you.", "T+5 P-6"),
    pick("Let the lords buy the burnt land cheap", "Fine new houses rise where the stalls were.", "N+8 P-9 T+3"),
  ]),
  card("prophet", "The prophet", "A barefoot prophet says the crown should belong to nobody.", [
    pick("Arrest him", "He preaches from his cell. People gather at the window.", "P-8 N+5"),
    risk("Debate him in public", 50, ["You win the crowd. He shakes your hand.", "P+8 N+3"], ["He wins the crowd. You leave by the back door.", "P-6 N-6"]),
    pick("Invite him to live at court", "The people are charmed. The lords think you have gone mad.", "P+5 N-6"),
  ]),

  // ---- the Merchant League
  card("m-house", "The trading house", "The Merchant League wants to open a trading house in your capital.", [
    pick("Allow it", "Gold flows in. The old families feel pushed aside.", "T+9 N-4 fav:merchants+2 pow:merchants+1"),
    pick("Allow it, and tax it hard", "They pay. They are not pleased.", "T+5 fav:merchants-2"),
    pick("Refuse", "Your own traders are relieved.", "P+3 T-3 fav:merchants-1 pow:merchants-1"),
  ], { faction: "merchants" }),
  card("m-taxes", "The League's offer", "The League offers to buy the right to collect your taxes for you.", [
    pick("Sell it", "A fortune up front. The League's collectors are not gentle.", "T+13 P-9 fav:merchants+1 pow:merchants+1"),
    pick("Refuse", "Some things a crown should do itself.", "N+2 T-2 fav:merchants-1"),
    risk("Sell it, then cancel the deal", 45, ["You keep the gold. The League keeps a grudge.", "T+12 fav:merchants-3"], ["The League's lawyers take most of it back, in front of your court.", "T+4 N-6 fav:merchants-3"]),
  ], { faction: "merchants" }),
  card("m-smuggler", "The smuggler", "A League ship was caught smuggling in your harbour.", [
    pick("Seize the ship", "A fine ship, and a fine cargo.", "T+9 fav:merchants-2 pow:merchants-1"),
    pick("Take a bribe and look away", "Your harbour master buys a new coat. The court notices.", "T+6 N-4 fav:merchants+1"),
    pick("Let it go with a warning", "The League remembers a favour. Your own traders remember too.", "P-3 fav:merchants+2"),
  ], { faction: "merchants" }),

  // ---- the Temple of the Dawn
  card("t-temple", "The great temple", "The High Priestess asks for gold to build a great temple.", [
    pick("Give it", "The bells ring for you.", "T-10 P+7 fav:temple+2 pow:temple+1"),
    pick("Give land instead", "It was a lord's land. He is not at peace with it.", "N-6 P+4 fav:temple+1"),
    pick("Refuse", "The sermons this week are about greed.", "P-5 fav:temple-2"),
  ], { faction: "temple" }),
  card("t-courts", "Temple courts", "The Temple wants to judge crimes in its own courts.", [
    pick("Agree", "The priests judge gently, and gain a great deal of power.", "N-7 P+5 fav:temple+2 pow:temple+2"),
    pick("Refuse", "The lords keep their courts. The priests keep their tempers.", "N+4 P-3 fav:temple-2"),
    pick("Share the courts", "A compromise nobody loves.", "P+2 N-2 pow:temple+1"),
  ], { faction: "temple" }),
  card("t-thief", "The thieving priest", "A priest was caught stealing from the poor box.", [
    pick("Punish him in public", "The people cheer. The Temple is shamed.", "P+6 fav:temple-2 pow:temple-1"),
    pick("Hand him to the Temple quietly", "He is moved to a parish far away. People talk.", "P-4 fav:temple+2"),
    pick("Fine the Temple", "The Temple pays, and prays for your soul through gritted teeth.", "T+8 fav:temple-3"),
  ], { faction: "temple" }),

  // ---- the Bandit Lords
  card("b-deal", "The bandits' deal", "The Bandit Lords offer you a deal: pay them, and your roads stay safe.", [
    pick("Pay", "The roads are quiet. The bandits are richer.", "T-8 P+4 fav:bandits+2 pow:bandits+1"),
    pick("Refuse, and send patrols", "Your soldiers hold the roads, at a cost.", "A-6 P+3 fav:bandits-2 pow:bandits-1"),
    risk("Follow the messenger and attack their camp", 50, ["You catch them asleep and take their loot.", "A+5 T+6 fav:bandits-3 pow:bandits-2"], ["It was a trap. Few of your men come back.", "A-9 fav:bandits-3 pow:bandits+1"]),
  ], { faction: "bandits" }),
  card("b-captain", "The bandit captain", "A famous bandit captain offers to join your army, with all his men.", [
    pick("Accept", "Your army grows. The lords he robbed are speechless.", "A+10 N-7 fav:bandits+1"),
    pick("Refuse", "He shrugs and rides back to the hills.", "fav:bandits-1"),
    pick("Hang him", "The lords are delighted. The hills want revenge.", "N+4 A+2 fav:bandits-3 pow:bandits-1"),
  ], { faction: "bandits" }),
  card("b-ransom", "The ransom", "Bandits have taken a lord's daughter. They want a ransom.", [
    pick("Pay it", "She comes home. The bandits buy more swords.", "T-9 N+7 pow:bandits+1"),
    risk("Send a rescue party", 50, ["She is saved, and the camp is burnt.", "A+5 N+8 fav:bandits-2 pow:bandits-1"], ["The rescue fails. The lords blame you.", "A-7 N-8 fav:bandits-1"]),
    pick("Refuse to deal with bandits", "Her family will not forgive you.", "N-9"),
  ], { faction: "bandits" }),

  // ---- the Dragon Cult
  card("c-preachers", "Hooded preachers", "Hooded strangers are preaching in the market. They say a dragon sleeps under the mountain.", [
    pick("Drive them out", "It takes more soldiers than you expected.", "A-3 fav:cult-2 pow:cult-1"),
    pick("Let them preach", "The crowds get bigger each day. Your lords are uneasy.", "N-3 fav:cult+1 pow:cult+2"),
    risk("Go and listen yourself", 50, ["They teach you an old secret of war.", "A+8 fav:cult+2 pow:cult+1"], ["The court sees its ruler kneeling to cultists.", "N-9 pow:cult+1"]),
  ], { faction: "cult" }),
  card("c-tower", "The empty tower", "The Dragon Cult offers a chest of old gold. All they ask for is an empty tower.", [
    pick("Take the gold", "Strange lights burn in the tower at night.", "T+12 P-3 fav:cult+2 pow:cult+2"),
    pick("Refuse", "They bow and leave. They do not look worried.", "fav:cult-1"),
    risk("Take the gold, then burn the tower", 45, ["The tower burns. Nobody comes out.", "T+12 fav:cult-3 pow:cult-1"], ["They were warned. They burn a village in return.", "T+12 P-8 A-5 fav:cult-3"]),
  ], { faction: "cult" }),
  card("c-children", "The lost children", "Children are vanishing from the hill villages. The people blame the Cult.", [
    pick("Send soldiers into the hills", "They find the children, and a fight.", "A-7 P+7 fav:cult-3 pow:cult-2"),
    pick("Offer a reward for news", "A few come home. Most do not.", "T-6 P+4 pow:cult-1"),
    pick("Do nothing", "The hill villages empty out.", "P-9 fav:cult+1 pow:cult+1"),
  ], { faction: "cult" }),

  // ---- the Circle of Mages
  card("g-school", "The school of mages", "The Circle of Mages asks to open a school in your capital.", [
    pick("Allow it", "The mages are useful in a war. The neighbours hate the noises.", "P-4 A+5 fav:mages+2 pow:mages+1"),
    risk("Allow it, if they serve the army", 55, ["Your soldiers now march with fire at their backs.", "A+10 fav:mages+1"], ["A lesson goes wrong. A barracks burns down.", "A-8 fav:mages-1"]),
    pick("Forbid it", "The people are relieved.", "P+4 fav:mages-2 pow:mages-1"),
  ], { faction: "mages" }),
  card("g-gold", "Rain of gold", "A mage offers to make it rain gold for one night. For a price.", [
    risk("Pay him", 50, ["It rains gold. Actual gold.", "T+14 fav:mages+1"], ["It rains frogs.", "T-9 P-3"]),
    pick("Refuse", "He shrugs and goes to find another crown.", "fav:mages-1"),
    pick("Arrest him as a fraud", "The court approves. The Circle does not.", "N+4 P+2 fav:mages-3"),
  ], { faction: "mages" }),
  card("g-storm", "The unmoving storm", "A storm that will not move sits above your capital. The mages say they can end it.", [
    pick("Pay them", "The sun comes out. It was not cheap.", "T-8 P+7 fav:mages+1 pow:mages+1"),
    pick("Order them to do it for nothing", "They do it. They will remember.", "P+5 fav:mages-3"),
    pick("Wait it out", "It rains for a month.", "P-8"),
  ], { faction: "mages" }),

  // ---- the Free Cities
  card("f-treaty", "The treaty", "The Free Cities ask you to sign a trade treaty.", [
    pick("Sign it", "Trade grows. Your lords dislike dealing with commoners as equals.", "T+8 N-5 fav:cities+2 pow:cities+1"),
    risk("Sign it, and demand tribute", 45, ["They pay rather than argue.", "T+13 fav:cities-2"], ["They tear up the treaty and close their gates to you.", "T-4 N-4 fav:cities-3"]),
    pick("Refuse", "The lords approve. The harbours are quieter.", "N+3 T-3 fav:cities-2"),
  ], { faction: "cities" }),
  card("f-serfs", "Runaway serfs", "Serfs are running away to the Free Cities, where nobody owns them.", [
    pick("Close the roads", "The lords keep their workers.", "N+6 P-8 fav:cities-2"),
    pick("Let them go", "The fields are emptier. The people who stay feel freer.", "N-8 P+5 fav:cities+2 pow:cities+1"),
    pick("Free your own serfs", "The land has never seen a day like it. Neither have the lords.", "P+12 N-12 fav:cities+3"),
  ], { faction: "cities" }),
  card("f-guards", "Guards for hire", "The Free Cities ask for your soldiers to guard their walls. They will pay well.", [
    pick("Send them", "Good money for quiet work.", "T+10 A-8 fav:cities+2"),
    pick("Refuse", "They hire someone else.", "fav:cities-1"),
    risk("Send them, with orders to open the gates for you", 40, ["A city falls to you in one night.", "T+14 A+4 N+4 fav:cities-4 pow:cities-3"], ["Your men are thrown from the walls.", "A-12 fav:cities-4"]),
  ], { faction: "cities" }),

  // ---- cards only some rulers see
  card("x-beloved", "The crowd", "A crowd has gathered under your window. They just want to see you.", [
    pick("Wave, and throw coins", "They cheer until dark.", "T-5 P+8"),
    pick("Give a speech against greedy lords", "The crowd roars. The lords hear every word.", "P+10 N-9"),
    pick("Stay inside", "They wait, then drift away.", "P-4"),
  ], { trait: "beloved" }),
  card("x-warlord", "The border raid", "Your captains ask you to lead a border raid yourself, like in the old days.", [
    risk("Lead it", 60, ["You come home with wagons of loot.", "A+8 T+8 N+3"], ["An ambush. You barely get out.", "A-8 P-4"]),
    pick("Send them without you", "A small raid, a small prize.", "A+3 T+4"),
    pick("Forbid it", "The border farmers are grateful. The captains are restless.", "A-6 P+3"),
  ], { trait: "warlord" }),
  card("x-miser", "The forgotten vault", "You find a forgotten vault under the castle, full of your grandfather's gold.", [
    pick("Keep all of it", "You count it twice.", "T+14 N-4"),
    pick("Share it with the lords", "They did not expect that from you.", "T+6 N+7"),
    pick("Spend it on the people", "New wells, new roofs.", "P+10 T+2"),
  ], { trait: "miser" }),
  card("x-silver", "Two lords, one castle", "Two great lords want the same castle. Both expect you to choose them.", [
    risk("Promise it to both", 55, ["Each thinks he has won. You will sort it out later.", "N+10"], ["They compare letters.", "N-12"]),
    pick("Give it to the richer one", "His thanks come in gold.", "T+8 N-4"),
    pick("Keep it yourself", "A fine castle. Two angry lords.", "A+5 N-7"),
  ], { trait: "silver" }),
  card("x-paranoid", "The cupbearer", "You are sure your cupbearer is watching you too closely.", [
    risk("Have him followed", 50, ["He was a spy. You were right all along.", "N+6 A+4"], ["He is just short-sighted. The court thinks you are losing your mind.", "N-7"]),
    pick("Dismiss him", "His family is offended.", "N-3"),
    pick("Do nothing", "You sleep badly.", "A-3"),
  ], { trait: "paranoid" }),
  card("x-pious", "The second crowning", "The priests offer to crown you again in front of the whole city, as chosen by the gods.", [
    pick("Accept", "The city kneels. The lords shift on their feet.", "P+9 N-5 fav:temple+1"),
    pick("Refuse humbly", "Even your refusal is admired.", "P+4"),
    pick("Accept, and sell the best seats", "A holy day, and a profitable one.", "T+8 P-5"),
  ], { trait: "pious" }),
  card("x-ruthless", "The village that said no", "A village has refused to pay its taxes.", [
    pick("Burn it", "Every other village pays early this year.", "T+3 A+5 P-11"),
    pick("Take hostages", "They pay.", "T+7 P-7 N+2"),
    pick("Forgive it, this once", "Your captains do not recognise you.", "P+5 A-5"),
  ], { trait: "ruthless" }),
  card("x-lucky", "The dice game", "A stranger at the gate offers a game of dice. His stake is a ruby the size of an egg.", [
    risk("Play", 50, ["The dice love you. They always have.", "T+13 P+2"], ["Not today.", "T-9"]),
    pick("Buy the ruby instead", "It looks very well on the crown.", "T-6 N+6"),
    pick("Send him away", "The court thinks you have lost your nerve.", "N-2"),
  ], { trait: "lucky" }),

  // ---- grain, timber and the land itself
  card("rats", "Rats in the granary", "Rats have got into the granary. Half the grain is spoiled.", [
    pick("Burn the bad grain", "The smoke hangs over the city, but the bread is clean.", "G-6 P+3"),
    pick("Bring in rat-catchers", "They are dear, and good at it.", "T-6"),
    pick("Sell the bad grain quickly", "It is sold before anyone looks closely.", "G-8 T+8 P-5"),
  ]),
  card("loggers", "The old forest", "Loggers want to cut down the old forest.", [
    pick("Let them", "The timber yards are full. The forest folk are homeless.", "W+10 P-5"),
    pick("Protect the forest", "The forest folk bless you. The lords wanted the timber.", "P+5 N-4"),
    pick("Let them, and tax every tree", "Less timber, more gold.", "W+5 T+5 N-3"),
  ], { terrain: "forest" }),
  card("bumper", "A bumper crop", "The fields give twice what anyone hoped for.", [
    pick("Store it", "The granaries are full to the roof.", "G+10"),
    pick("Sell most of it abroad", "Foreign silver for grain you did not expect.", "G+3 T+9"),
    pick("Feast", "Nobody goes hungry this year.", "G+3 P+8"),
  ], { terrain: "farm" }),
  card("mine", "The mine collapse", "A tunnel in the gold mine has fallen in, with men inside.", [
    pick("Dig them out, whatever it costs", "Most of them live. The mine is shut for weeks.", "T-8 P+7"),
    pick("Seal the tunnel", "The mine reopens tomorrow. The widows do not forgive you.", "P-8 T+3"),
    pick("Send prisoners to dig", "The gold flows again.", "T+6 P-5"),
  ], { terrain: "hills" }),
  card("shipwrights", "The shipwrights", "Shipwrights ask for timber to build a war fleet.", [
    pick("Build the fleet", "Your banners are on the sea.", "W-8 A+9"),
    pick("Sell them the timber instead", "They build for someone else, and pay you well.", "W-6 T+8"),
    pick("Refuse", "The lords had hoped to be admirals.", "N-3"),
  ]),
  card("hungry-army", "A hungry army", "The army is eating the granaries bare.", [
    pick("Feed them", "A fed army is a loyal army.", "G-8 A+3"),
    pick("Send half of them home", "The fields get their workers back.", "A-10 G+3"),
    pick("Let them take food from the villages", "The soldiers eat. The villages do not.", "P-9"),
  ]),
  card("next-door", "Hunger next door", "The harvest has failed across your border. Hungry people are at your gates.", [
    pick("Send grain across the border", "Your neighbours will remember this.", "G-6 P+3 nbr:P+4"),
    pick("Close the border", "Your lords approve. The hunger stays on the other side.", "N+3 nbr:P-3"),
    pick("Sell them grain at a cruel price", "They pay. They have no choice.", "G-6 T+10 nbr:T-4"),
  ]),
  card("dam", "The dam", "Engineers want to dam the great river. Your fields would be green. The lands downstream would not.", [
    pick("Build it", "Your fields drink. Downstream, the river is a stream.", "W-5 G+8 nbr:G-4"),
    pick("Build it, and share the water", "It costs more timber, and everyone's fields do well.", "W-8 G+4 nbr:G+3"),
    pick("Leave the river alone", "The river folk cheer.", "P+2"),
  ]),
  card("fair", "The great fair", "Traders from every land ask to hold a great fair in your capital.", [
    pick("Host it", "A week of music and money. Every crown's traders go home richer.", "T-6 P+5 all:T+3"),
    pick("Host it, and tax every stall", "You grow rich. Every other crown's traders go home poorer.", "T+8 N+2 all:T-3"),
    pick("Refuse", "The fair goes elsewhere.", "P-3"),
  ]),
  card("beacons", "The beacons", "Your captains want to light the war beacons, to see who flinches.", [
    pick("Light them", "Every army on your borders stands to arms for nothing.", "A+4 nbr:A-3 nbr:P-2"),
    pick("Hold games of war instead", "Good practice, and good theatre.", "T-5 A+6"),
    pick("Forbid it", "The captains sulk.", "A-4 P+3"),
  ]),

  // ---- what your own choices bring back to you
  card("dragon", "The young dragon", "Your dragon has grown. It is eating the herds.", [
    pick("Feed it properly", "It grows larger, and it knows your voice.", "G-8 A+8"),
    pick("Let it hunt across the border", "It comes home fat. Your neighbours count their dead.", "A+4 P-3 nbr:A-6 nbr:P-4"),
    pick("Chain it under the castle", "The roaring keeps the city awake.", "A-4 P+4"),
  ], { needs: "dragon" }),
  card("vance", "Lord Vance collects", "Lord Vance has come about his loan. He has brought friends.", [
    pick("Pay him back", "He counts every coin, twice.", "T-12 N+4"),
    pick("Give him the right to tax your roads instead", "He leaves happy. Your carters will not be.", "N+9 P-6"),
    pick("Refuse", "He says nothing. That is worse.", "N-12"),
  ], { needs: "debt" }),
  card("witch-price", "The witch's price", "Your court healer wants something for her service: the old standing stones, and no questions.", [
    pick("Give her the stones", "Strange herbs grow there now. The sick get well.", "P+6 N-4"),
    pick("Refuse", "She leaves in the night. So do her cures.", "P-5 N+3"),
    risk("Ask what she wants them for", 50, ["She shows you. Your army will never fear the dark again.", "A+8"], ["You wish you had not asked.", "P-6 A-3"]),
  ], { needs: "witch" }),
  card("bread-riot", "Bread riots", "You sold the winter stores. Now the bakers have nothing to bake.", [
    pick("Open your own stores", "The crowd goes home with bread.", "G-8 P+9"),
    pick("Send in the soldiers", "The streets are cleared.", "P-10 A-3"),
    pick("Blame the grain traders", "The crowd burns a merchant's house instead of yours.", "P+4 N-6"),
  ], { needs: "soldgrain" }),
  card("tower-lights", "Lights in the tower", "The tower you gave the Dragon Cult glows red at night. The town below is emptying.", [
    pick("Storm it", "Your soldiers find things they will not talk about.", "A-7 P+5 fav:cult-3 pow:cult-2"),
    pick("Look away, for a price", "More old gold appears at your gate.", "T+6 P-4 pow:cult+2"),
    pick("Go to the rite yourself", "You come back changed. So does your army.", "N-8 A+8 fav:cult+2 pow:cult+1"),
  ], { needs: "tower" }),
  card("mercs-more", "The mercenaries want more", "The mercenaries you hired have learned what they are worth to you.", [
    pick("Pay", "They stay, for now.", "T-10"),
    pick("Dismiss them", "They go, taking what is not nailed down.", "A-10 P+3 T-3"),
    pick("Give them a village to rule", "They are yours for good. The village is not.", "P-8 A+3 N-3"),
  ], { needs: "mercs" }),
  card("flock", "The prophet's flock", "The prophet you took in now has thousands of followers, and they camp outside your walls.", [
    pick("Make him a minister", "The people feel heard. The lords feel sick.", "P+8 N-8"),
    pick("Send him away", "His flock follows him out, cursing you.", "P-9 N+5"),
    risk("Ask him to bless your army", 50, ["They march singing.", "A+8 P+3"], ["He tells them to lay down their spears. Some do.", "A-9"]),
  ], { needs: "prophet" }),
  card("butcher", "They call you the Butcher", "In the taverns you have a new name, and it is not a kind one.", [
    pick("Let them fear you", "Fear keeps order. It does not fill a hall with friends.", "A+6 P-8"),
    pick("A great act of mercy, in public", "Debts forgiven, prisoners freed. The name fades.", "T-6 P+8"),
    pick("Forbid the name", "Now they only whisper it.", "P-4 N+3"),
  ], { needs: "cruel" }),
  card("gentle", "They call you the Gentle", "Your mercy is famous. Your lords have started to test how far it goes.", [
    pick("Make an example of one of them", "The testing stops.", "N+6 P-5"),
    pick("Stay gentle", "The people adore you. The lords take a little more each month.", "P+5 N-6 A-3"),
    pick("Buy their good behaviour", "Gold works where steel was not wanted.", "T-8 N+6"),
  ], { needs: "kind" }),

  // ---- crisis cards: help everyone, help yourself, or look away
  card("w-grain", "Sharing the grain", "Snow in harvest month. The granaries will not last, and every crown is asked to share its grain.", [
    pick("Send grain to the common stores", "Fewer will starve across the land. Your own people tighten their belts.", "P-6 T-3 help+1"),
    pick("Sell grain at winter prices", "A fortune, made from hunger.", "T+10 P-4 threat+4"),
    pick("Lock the granaries", "Your people eat. Your lords wanted to sell.", "P+4 N-3"),
  ], { crisis: "winter" }),
  card("w-wolves", "Wolves", "Wolves, and worse, come down from the frozen hills.", [
    pick("Send hunters to every border", "Your soldiers freeze so that others may sleep.", "A-7 P+2 help+1"),
    pick("Guard your own villages only", "Your villages are safe.", "A-3 P+3"),
    pick("Sell furs and firewood at a high price", "The cold is good business.", "T+8 P-5 threat+3"),
  ], { crisis: "winter" }),
  card("h-council", "The war council", "Riders from the steppe are burning farms. A war council of all the crowns is called.", [
    pick("Send soldiers to the shared wall", "Your banners fly beside the others.", "A-8 N+2 help+1"),
    pick("Send gold instead", "Gold buys spears for the wall.", "T-8 help+1"),
    pick("Keep your army at home", "Your army is whole. Your seat at the council is empty.", "A+3 N-3 threat+3"),
  ], { crisis: "horde" }),
  card("h-khan", "The khan's offer", "The Horde's khan sends a quiet offer: pay him, and he will ride around your land.", [
    pick("Refuse, and warn the others", "The other crowns are ready when he comes.", "A-4 P+3 help+1"),
    pick("Pay him", "He rides around. Into someone else's land.", "T-9 A+2 threat+4"),
    risk("Sell him maps of your neighbours' land", 50, ["Nobody ever finds out.", "T+12 threat+6"], ["The maps are found, with your seal on them.", "T+6 N-8 P-6 threat+4"]),
  ], { crisis: "horde" }),
  card("p-healers", "The healers", "The red sickness is in the port towns. Healers ask every crown for help.", [
    pick("Send healers and gold", "It slows the sickness everywhere.", "T-8 P+2 help+1"),
    pick("Close your gates", "Nothing comes in. No sickness, and no trade.", "P-4 T-4"),
    pick("Sell cures that do not work", "Frightened people pay anything.", "T+10 P-6 threat+4"),
  ], { crisis: "plague" }),
  card("p-bodies", "The dead", "The dead are piling up outside the walls.", [
    pick("Bury them properly, at the crown's cost", "Grim work, done right. The sickness slows.", "T-6 A-3 help+1"),
    pick("Make the poor do it", "It gets done. They hate you for it.", "P-8 N+2"),
    pick("Leave them", "The crows are fat. The sickness spreads.", "P-5 threat+4"),
  ], { crisis: "plague" }),
  card("s-council", "The empty throne", "The High King is dead, and he left no heir. Lords everywhere are picking sides.", [
    pick("Call a peace council", "It is slow and costly, but swords stay in their sheaths.", "T-6 N-3 help+1"),
    pick("Back the strongest claimant", "Your lords love a winner. The war gets bigger.", "N+6 A-4 threat+3"),
    pick("Stay out of it", "Both sides call you a coward.", "N-4"),
  ], { crisis: "throne" }),
  card("s-march", "The claimant", "A claimant to the High Throne asks to march his army through your land.", [
    pick("Refuse, and hold the passes", "His war stalls at your border.", "A-7 N+2 help+1"),
    pick("Allow it, for a price", "His soldiers pay in gold and take the rest in chickens.", "T+10 P-5 threat+4"),
    pick("Join him", "Your lords ride out under his banner.", "A-5 N+7 threat+3"),
  ], { crisis: "throne" }),
];

export const cardById = (id: string) => CARDS.find((c) => c.id === id);

/**
 * Choices that are remembered. The key is a card and the number of the choice (with "win" or
 * "lose" for a gamble); the value is what it sets up. A ruler who has set something up will
 * sooner or later be dealt the card that needs it.
 */
export const FLAGS: Record<string, string> = {
  "dragon-egg:0:win": "dragon",
  "loan:0": "debt",
  "witch:2:win": "witch",
  "grain-trader:0": "soldgrain",
  "c-tower:0": "tower",
  "mercenaries:0": "mercs",
  "prophet:2": "prophet",
  "deserters:0": "cruel",
  "poachers:0": "cruel",
  "army-pay:2": "cruel",
  "x-ruthless:0": "cruel",
  "miners:1": "cruel",
  "deserters:1": "kind",
  "poachers:2": "kind",
  "refugees:0": "kind",
  "flood:1": "kind",
};

/**
 * Cards that come looking for a ruler in a particular state: a bar (or a store) that is low
 * or high makes the card three times as likely. Nobody is told any of this.
 */
export const LEANS: Record<string, [Meter | Stock, "low" | "high"]> = {
  "tax-collector": ["t", "low"], debts: ["t", "low"], "army-pay": ["t", "low"], loan: ["t", "low"],
  statue: ["t", "high"], "dragon-egg": ["t", "high"], prince: ["t", "high"], "x-lucky": ["t", "high"],
  parade: ["a", "low"], fort: ["a", "low"], mercenaries: ["a", "low"], shipwrights: ["a", "low"],
  veterans: ["a", "high"], "hungry-army": ["a", "high"], tournament: ["a", "high"], beacons: ["a", "high"],
  harvest: ["p", "low"], minstrel: ["p", "low"], poachers: ["p", "low"], miners: ["p", "low"], flood: ["p", "low"],
  prophet: ["p", "high"], guilds: ["p", "high"], wedding: ["p", "high"],
  knife: ["n", "low"], hunt: ["n", "low"], heir: ["n", "low"],
  duel: ["n", "high"], toll: ["n", "high"], "x-silver": ["n", "high"],
  "grain-trader": ["g", "high"], rats: ["g", "high"], "next-door": ["g", "high"], bumper: ["g", "low"],
  loggers: ["w", "low"], dam: ["w", "high"],
};

// ---------------------------------------------------------------- the map

export const TERRAIN = {
  farm: { name: "Farmland", gives: "grain" },
  forest: { name: "Forest", gives: "timber" },
  hills: { name: "Gold hills", gives: "gold" },
} as const;

export const PROVINCE_NAMES = ["Ashford", "Brackenmoor", "Caldwell", "Dunmere", "Eastmarch", "Fenwick", "Greywater", "Hollowell", "Ironvale", "Jarrow", "Kestrel Down", "Lowmoor", "Marrowgate", "Northfell", "Oakhollow", "Pendrake", "Quillfen", "Ravenscar", "Stonehythe", "Thornbury", "Ulverwick", "Valewood", "Westmark", "Wyrmrest", "Yarrowby", "Amberley", "Blackmere", "Crowfield", "Deepdale", "Elmstead", "Foxhollow", "Goldcliff", "Harrowgate", "Ivybridge", "Kingsfall", "Larkmoor", "Mossgiel", "Nettlecombe", "Otterburn", "Saltmarsh"];

// ---------------------------------------------------------------- the factions

export interface Faction {
  id: string;
  name: string;
  blurb: string;
  /** How likely it is to hurt rather than help a ruler it has no feelings about. */
  lean: number;
  /** How likely it is to grow stronger each season. */
  up: number;
  help: { say: string; e: Effects };
  harm: { say: string; e: Effects };
  /** What happens to every ruler when it reaches full power. */
  apex: { say: string; e: Effects };
}

const act = (say: string, code: string) => ({ say, e: fx(code) });

/** {R} is the ruler it happens to. Four of these six are in each game. */
export const FACTIONS: Faction[] = [
  { id: "merchants", name: "The Merchant League", blurb: "Traders who buy and sell everything, crowns included.", lean: 0.4, up: 0.35,
    help: act("The Merchant League sends a trade fleet to {R}'s harbours.", "T+8"),
    harm: act("The Merchant League closes its markets to {R}.", "T-8 N-3"),
    apex: act("The Merchant League calls in every debt in the land at once.", "T-12 N-4") },
  { id: "temple", name: "The Temple of the Dawn", blurb: "Priests the common people listen to.", lean: 0.4, up: 0.35,
    help: act("The Temple blesses {R}'s rule from every pulpit.", "P+7 N+2"),
    harm: act("The Temple preaches against {R}.", "P-7 N-3"),
    apex: act("A holy fever sweeps the land. People obey the priests, not the crowns.", "P-8 N-8") },
  { id: "bandits", name: "The Bandit Lords", blurb: "Robbers in the hills. They hit whoever looks weak.", lean: 0.75, up: 0.45,
    help: act("Sell-swords from the Bandit Lords join {R}'s army.", "A+7"),
    harm: act("Bandits raid {R}'s roads.", "T-7 P-4"),
    apex: act("A Bandit King is crowned in the hills. No road in the land is safe.", "T-10 A-8") },
  { id: "cult", name: "The Dragon Cult", blurb: "They want to wake something under the mountain.", lean: 0.65, up: 0.45,
    help: act("The Dragon Cult leaves a chest of old gold at {R}'s gate.", "T+6 A+3"),
    harm: act("Cult fires burn in {R}'s villages.", "P-7 A-3"),
    apex: act("The mountain cracks open. The dragon is awake.", "P-12 A-10") },
  { id: "mages", name: "The Circle of Mages", blurb: "Powerful, proud and not very careful.", lean: 0.5, up: 0.35,
    help: act("The mages bring good weather to {R}'s fields.", "P+5 T+4"),
    harm: act("A spell goes wrong over {R}'s capital.", "P-5 N-4"),
    apex: act("Wild magic tears across the land. Gold turns to lead and crops to ash.", "T-9 P-9") },
  { id: "cities", name: "The Free Cities", blurb: "Rich towns with no lords. Serfs dream of them.", lean: 0.45, up: 0.35,
    help: act("The Free Cities send craftsmen to {R}.", "P+4 T+5"),
    harm: act("The Free Cities shelter {R}'s runaways and rebels.", "N-6 P-3"),
    apex: act("The Free Cities form a league and stop paying anyone anything.", "T-9 N-8") },
];

// ---------------------------------------------------------------- the crises

export interface Crisis {
  id: string;
  name: string;
  intro: string;
  /** What the land hears as it gets worse: the first blow, the second, the last. */
  strikes: string[];
  averted: string;
  e: Effects;
  /** A ruler with plenty of this takes only half of each blow. */
  shield?: Meter;
}

export const CRISES: Crisis[] = [
  { id: "winter", name: "The Long Winter", intro: "The old women say a long winter is coming. The birds have already left.",
    strikes: ["The first snow falls in autumn. Food is short everywhere.", "The rivers have frozen solid. Villages are starving.", "The Long Winter is at its worst. Whole towns are empty."],
    averted: "Spring comes at last. The shared granaries held, and the Long Winter is over.", e: fx("P-5 T-3"), shield: "t" },
  { id: "horde", name: "The Horde", intro: "Riders have been seen on the eastern steppe. More each week.",
    strikes: ["The Horde burns the border farms.", "The Horde breaks through the outer forts.", "The Horde pours across the land. Every crown must fight for its life."],
    averted: "The shared wall held. The Horde turns back to the steppe.", e: fx("A-5 T-3"), shield: "a" },
  { id: "plague", name: "The Red Plague", intro: "Sailors tell of a red sickness in ports across the sea.",
    strikes: ["The Red Plague reaches the harbours.", "The Red Plague is in every city. The bells never stop.", "The Red Plague is at its worst. There are not enough left to bury the dead."],
    averted: "The healers got ahead of it. The Red Plague burns itself out.", e: fx("P-6 A-2") },
  { id: "throne", name: "The War of the High Throne", intro: "The old High King is dying, and he has no heir.",
    strikes: ["The High King is dead. Lords everywhere start picking sides.", "The claimants are at war. Lords change sides by the week.", "The War of the High Throne reaches every castle in the land."],
    averted: "A peace council chooses a new High King. The war is over before it began.", e: fx("N-5 A-3"), shield: "n" },
];

// ---------------------------------------------------------------- traits and secret goals

export const TRAITS = [
  { id: "beloved", name: "Beloved", text: "You start with more People, and lose less of their love.", start: "P+8" },
  { id: "miser", name: "Miser", text: "You start with more Treasury, and lose less gold. The people like you less.", start: "T+8 P-4" },
  { id: "warlord", name: "Warlord", text: "You start with more Army, and fight better in raids. The lords are wary of you.", start: "A+8 N-4" },
  { id: "silver", name: "Silver-tongued", text: "You start with more Nobles, and lose less of their support.", start: "N+8" },
  { id: "paranoid", name: "Paranoid", text: "Spies sent at you are caught, and you always find out who spreads rumours. The court finds you tiring.", start: "N-4" },
  { id: "lucky", name: "Lucky", text: "Gambles go your way more often.", start: "" },
  { id: "pious", name: "Pious", text: "The people's love grows faster for you, and the Temple favours you.", start: "fav:temple+2" },
  { id: "ruthless", name: "Ruthless", text: "Your Army grows faster. The people fear you, and you lose their love faster.", start: "" },
];

export const GOALS = [
  { id: "hoarder", name: "The Hoarder", text: "Still be on your throne at the end, with your Treasury at 70 or more.", multi: false },
  { id: "conqueror", name: "The Conqueror", text: "Still be on your throne at the end, with your Army at 70 or more.", multi: false },
  { id: "peoples", name: "The People's Crown", text: "Still be on your throne at the end, with your People at 70 or more.", multi: false },
  { id: "courtier", name: "The Lords' Favourite", text: "Still be on your throne at the end, with your Nobles at 70 or more.", multi: false },
  { id: "balanced", name: "The Steady Hand", text: "Still be on your throne at the end, with all four of your bars between 35 and 65.", multi: false },
  { id: "servant", name: "The Secret Servant", text: "You secretly serve {F}. It must end the game with a power of 7 or more. This counts even if you fall.", multi: false },
  { id: "saviour", name: "The Saviour", text: "Choose to help against the crisis at least 3 times. This counts even if you fall.", multi: false },
  { id: "landlord", name: "The Landlord", text: "Still be on your throne at the end, holding 6 provinces or more.", multi: false },
  { id: "granary", name: "The Full Granary", text: "Still be on your throne at the end, with 40 grain or more in your stores.", multi: false },
  { id: "lastcrown", name: "The Last Crown", text: "Be the only ruler still on a throne when the game ends.", multi: true },
  { id: "kingbreaker", name: "The Kingbreaker", text: "Have a hand in another ruler's fall: your raid, army, rumours or whisper must reach them in the season they fall. This counts even if you fall later.", multi: true },
  { id: "peacemaker", name: "The Peacemaker", text: "Still be on your throne at the end, in a pact with another ruler, having never broken one.", multi: true },
];
