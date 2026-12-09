// Generates a deck primer (Markdown): what the deck is trying to do, how it wins,
// a turn-by-turn guide to playing it, key cards (and why), and stats.
// Written for someone picking the deck up for the first time, so it names real cards
// from the list at every step instead of speaking in generalities.

import { ROLE_LABEL, THEMES, detectThemes, detectTribe, isCreature, isLand, rolesOf, themeMatches, type Role, type Theme } from './analysis';
import { BRACKETS } from './brackets';
import { quality } from './deckBuilder';
import { fitScore, fits, parseDescription, pluralType } from './describe';
import { deckStats, roleSummary, type ResolvedCard } from './stats';
import type { Card, Color, Deck } from './types';

const COLOR_NAME: Record<Color, string> = { W: 'White', U: 'Blue', B: 'Black', R: 'Red', G: 'Green' };

/** How each theme plays, in plain words. */
interface Playbook {
  /** "This deck wants to …" */
  goal: string;
  /** Why it works / what the engine is. */
  engine: string;
  /** How it wins. */
  wins: string;
  early: string;
  mid: string;
  close: string;
  avoid: string[];
  /** Cards that make the plan work (matched against the list). */
  payoff?: RegExp;
}

const PLAYBOOK: Record<string, Playbook> = {
  tokens: {
    goal: 'fill the battlefield with lots of small creature tokens, then make them all bigger at once',
    engine: 'Token makers give you several bodies per card, and "anthem" effects (creatures you control get +X/+X) turn a crowd of 1/1s into a lethal army.',
    wins: 'Attack with a wide board after an anthem or overrun effect, so opponents cannot block enough creatures.',
    early: 'Play cheap token makers and mana. Spread out — two small token makers are better than one big threat here.',
    mid: 'Keep adding bodies every turn. Hold your anthem or overrun until the board is wide enough to deal a big chunk of damage in one swing.',
    close: 'Cast the anthem/overrun and attack with everything at the player who has the fewest blockers.',
    avoid: ['Casting your own board wipe when you have the biggest board.', 'Overextending into an obvious board wipe: keep a few token makers in hand to rebuild.'],
    payoff: /creatures you control get \+|tokens? you control get|overrun|whenever (one or more )?(other )?creatures? (you control )?enters?/,
  },
  counters: {
    goal: 'put +1/+1 counters on your creatures and keep multiplying them',
    engine: 'Each counter you place makes a permanent stat boost; proliferate and doubling effects add counters to every creature at once.',
    wins: 'A few huge creatures (often with trample) end the game in combat.',
    early: 'Play creatures that come in with counters or grow each turn.',
    mid: 'Add proliferate and doublers. Spread counters around so a single removal spell doesn\'t undo your work.',
    close: 'Use proliferate or a doubler right before combat and swing with your biggest creatures.',
    avoid: ['Putting every counter on one creature — it becomes the only target for removal.'],
    payoff: /proliferate|double the number|twice that many|\+1\/\+1 counters? on each/,
  },
  graveyard: {
    goal: 'use your graveyard as a second hand: fill it, then bring the best cards back',
    engine: 'Self-mill and discard put cards in the graveyard on purpose; recursion returns the best creatures for a fraction of their cost.',
    wins: 'Overwhelm opponents by reusing your best threats faster than they can deal with them.',
    early: 'Play self-mill and discard outlets. A full graveyard early makes every later recursion spell better.',
    mid: 'Start returning your best creatures. Value creatures with "enters" or "dies" abilities are the best targets.',
    close: 'Reanimate your biggest threat or loop creatures for a final push.',
    avoid: ['Ignoring graveyard hate at the table — keep a backup plan if your graveyard gets exiled.', 'Milling yourself so much that you run out of library.'],
    payoff: /from your graveyard to the battlefield|return target creature card from your graveyard/,
  },
  sacrifice: {
    goal: 'sacrifice your own creatures for value and drain opponents each time one dies',
    engine: 'Sacrifice outlets turn any creature into a resource, and "whenever a creature dies" payoffs drain or draw every time you use them.',
    wins: 'Repeated life drain from death triggers — often a big turn where you sacrifice many creatures at once.',
    early: 'Play fodder (tokens and creatures that leave something behind) and a free sacrifice outlet.',
    mid: 'Land the death-trigger payoffs, then sacrifice only when it gains you something (in response to removal, or for a drain).',
    close: 'With several payoffs out, sacrifice everything in one turn to drain the table.',
    avoid: ['Sacrificing creatures with nothing to gain from it.', 'Leaving your payoffs exposed before you have fodder to use them.'],
    payoff: /whenever [^.]*(creature|another creature)[^.]* dies|each opponent loses \d+ life/,
  },
  artifacts: {
    goal: 'play lots of cheap artifacts and turn them into mana, cards and damage',
    engine: 'Cheap artifacts trigger "whenever an artifact enters" payoffs and fuel artifact-count effects.',
    wins: 'An artifact payoff or big artifact threat once the board is full.',
    early: 'Mana rocks and cheap artifacts first — they ramp you and power up later payoffs.',
    mid: 'Land payoffs that care about artifacts and use treasures/clues to keep your hand full.',
    close: 'Cast your biggest threat or swing with artifact creatures boosted by your payoffs.',
    avoid: ['Running into artifact wipes with everything on board — keep some in hand.'],
    payoff: /whenever (an|another) artifact|for each artifact you control|artifacts you control/,
  },
  enchantments: {
    goal: 'build an engine out of enchantments that draw cards and grow your advantage every turn',
    engine: 'Enchantress effects draw a card whenever you cast an enchantment, so each piece replaces itself.',
    wins: 'Enchantment payoffs or creatures made big by auras.',
    early: 'Play an enchantress (draw-on-cast) before your other enchantments.',
    mid: 'Chain enchantments, drawing cards as you go, and protect the engine.',
    close: 'Turn the enchantments into damage with your payoffs.',
    avoid: ['Casting enchantments before your draw engine is out when you can wait a turn.'],
    payoff: /whenever you cast an enchantment|constellation|for each enchantment/,
  },
  spells: {
    goal: 'cast lots of instants and sorceries and trigger spell payoffs each time',
    engine: 'Cheap spells draw cards, make tokens or deal damage through "whenever you cast an instant or sorcery" payoffs.',
    wins: 'A big turn chaining several spells, copying them, or burning opponents with payoff triggers.',
    early: 'Play card draw and cheap cantrips; keep mana open on opponents\' turns.',
    mid: 'Land a spell payoff, then cast several spells per turn cycle.',
    close: 'Chain spells in one turn — copy effects and spell payoffs turn this into lethal damage or a huge board.',
    avoid: ['Tapping out for one spell at a time when you could chain several in one turn.'],
    payoff: /whenever you cast (an|a) (instant|sorcery|noncreature)|magecraft|copy target (instant|sorcery)/,
  },
  lifegain: {
    goal: 'gain life every turn and turn each life-gain trigger into value',
    engine: 'Small, frequent life gain triggers payoffs that grow creatures, draw cards or drain opponents.',
    wins: 'Payoffs that drain or create big creatures from all that life gain.',
    early: 'Play cheap lifelink and life-gain sources.',
    mid: 'Add payoffs ("whenever you gain life…"). Many small gains are better than one big one.',
    close: 'Swing with creatures grown by your payoffs or drain the table.',
    avoid: ['Treating a high life total as the plan — life only matters if your payoffs use it.'],
    payoff: /whenever you gain life/,
  },
  landfall: {
    goal: 'play extra lands every turn and trigger landfall payoffs each time',
    engine: 'Ramp and extra land drops trigger landfall creatures and enchantments several times per turn.',
    wins: 'Big landfall payoffs (tokens, damage or huge creatures) once you are far ahead on lands.',
    early: 'Ramp spells first — every extra land now is a free trigger later.',
    mid: 'Play landfall payoffs before your extra-land effects so each land counts.',
    close: 'Use fetch lands and extra land drops in one turn for a burst of triggers.',
    avoid: ['Playing your land before the landfall creature that turn.'],
    payoff: /landfall|whenever a land (you control )?enters/,
  },
  voltron: {
    goal: 'suit up one creature (usually your commander) with equipment and auras and win with commander damage',
    engine: 'Equipment and auras stack on the commander; 21 combat damage from one commander knocks a player out.',
    wins: 'Commander damage: 21 damage from your commander to each opponent.',
    early: 'Play cheap equipment and protection, and your commander as soon as it is safe.',
    mid: 'Equip the commander and attack every turn. Give it evasion (flying, unblockable) or protection first.',
    close: 'Keep protection up and finish players one at a time with commander damage.',
    avoid: ['Going all-in without protection — removal on a fully loaded commander is a huge loss.'],
    payoff: /equipped creature|enchanted creature gets|double strike/,
  },
  combat: {
    goal: 'pressure opponents early and push through combat damage every turn',
    engine: 'Efficient creatures and attack triggers make every combat step profitable.',
    wins: 'Repeated attacks, extra combat steps and haste threats.',
    early: 'Play creatures on curve and start attacking.',
    mid: 'Attack the player who can block the least; use haste threats and attack triggers.',
    close: 'Extra combats, trample or evasion to push through the last points.',
    avoid: ['Holding back creatures out of fear — this deck loses if the game goes long.'],
    payoff: /whenever [^.]* attacks|extra combat|combat damage to a player/,
  },
  draw: {
    goal: 'draw extra cards every turn and punish opponents for drawing',
    engine: 'Draw triggers and wheel effects turn card advantage into damage or value.',
    wins: 'Payoffs that deal damage whenever players draw, or simply out-carding the table.',
    early: 'Play draw engines and cheap interaction.',
    mid: 'Land the "whenever you draw" payoffs, then cast your draw spells.',
    close: 'A big wheel or mass draw with payoffs out.',
    avoid: ['Giving opponents cards without a payoff out.'],
    payoff: /whenever (you|a player|an opponent) draws?/,
  },
  blink: {
    goal: 'repeatedly flicker your creatures to reuse their "enters the battlefield" abilities',
    engine: 'Blink effects exile and return a creature, triggering its enter ability again — removal, draw or ramp every time.',
    wins: 'Out-valuing the table, then winning with a big threat or repeated drain.',
    early: 'Play creatures with strong enter abilities.',
    mid: 'Add repeatable blink effects and loop the best enter abilities each turn.',
    close: 'Blink your threats to dodge removal and keep attacking.',
    avoid: ['Blinking a creature with nothing useful when it enters.'],
    payoff: /exile [^.]* then return|panharmonicon|enters[^.]* triggers? an additional time/,
  },
};

const GOOD_STUFF: Playbook = {
  goal: 'play efficient, powerful cards, keep up interaction, and win with the best threats',
  engine: 'There is no single combo or theme: every card is strong on its own, so you can adapt to the table.',
  wins: 'Your strongest creatures and finishers, once the other players have used up their answers.',
  early: 'Ramp and draw. Do not rush — a good mana base matters more than an early threat.',
  mid: 'Deploy one or two threats at a time and hold removal for whatever would beat you.',
  close: 'Commit your finishers once the table is low on answers.',
  avoid: ['Using removal on the first thing you see — save it for real threats.'],
};

const tribalPlaybook = (tribe: string): Playbook => ({
  goal: `assemble a critical mass of ${pluralType(tribe)} and lean on the cards that reward having many of them`,
  engine: `${pluralType(tribe)} make each other stronger: "lords" give them +1/+1, and other payoffs draw cards or make more ${pluralType(tribe)}.`,
  wins: `A wide board of ${pluralType(tribe)} pumped by lords and payoffs.`,
  early: `Play cheap ${pluralType(tribe)} and mana.`,
  mid: `Add the ${tribe} payoffs and lords, then start attacking.`,
  close: `Attack with all your ${pluralType(tribe)} once your lords are out.`,
  avoid: ['Dumping your whole hand into a board wipe — keep a few creatures back to rebuild.'],
  payoff: new RegExp(`\\b(other |another )?${tribe}s? (you control|spells?|get)`, 'i'),
});

function bar(n: number, max: number, width = 20) {
  return '█'.repeat(max ? Math.round((n / max) * width) : 0) || (n ? '▏' : '');
}

function joinList(items: string[]) {
  if (items.length <= 1) return items[0] ?? '';
  return `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`;
}

const lc = (s: string) => s.toLowerCase();
const named = (cards: Card[], n: number) => joinList(cards.slice(0, n).map((c) => `**${c.name}**`));
const byQuality = (cards: Card[]) => [...cards].sort((a, b) => quality(b) - quality(a));

/** One line on why a card is in the deck. */
function whyCard(c: Card, themes: Theme[], tribe: string | undefined, description?: ReturnType<typeof parseDescription>): string {
  const bits: string[] = [];
  const t = lc(c.oracle_text);
  for (const th of themes) if (PLAYBOOK[th.id]?.payoff?.test(t)) bits.push(`${th.label} payoff`);
  const syn = themeMatches(c, themes, tribe);
  if (!bits.length && syn.length) bits.push(syn.map((s) => (s.startsWith('tribe:') ? `${s.slice(6)} synergy` : THEMES.find((x) => x.id === s)?.label ?? s)).join(', '));
  const roles = rolesOf(c).filter((r) => r !== 'land');
  if (roles.length) bits.push(roles.map((r) => ROLE_LABEL[r].toLowerCase()).join(', '));
  if (description) {
    const f = fitScore(c, description);
    if (fits(f) && f.reasons[0]) bits.push(`on theme (${f.reasons[0]})`);
  }
  return bits.join(' · ') || 'strong card on its own';
}

export function generatePrimer(deck: Deck, cards: ResolvedCard[]): string {
  const commanders = cards.filter((c) => c.board === 'commander');
  const main = cards.filter((c) => c.board !== 'maybe');
  const ninetyNine = main.filter((c) => c.board === 'main');
  const nonland = ninetyNine.filter((c) => !isLand(c.card)).map((c) => c.card);
  const commander = commanders[0]?.card;
  const stats = deckStats(main);
  const themes = deck.themes?.length ? THEMES.filter((t) => deck.themes!.includes(t.id)) : commander ? detectThemes(commander) : [];
  const tribe = commander ? detectTribe(commander) : undefined;
  const identity = commander?.color_identity ?? [];
  const bracket = deck.bracket ?? stats.bracket.bracket;
  const description = deck.description ? parseDescription(deck.description) : undefined;
  const books = [...themes.map((t) => PLAYBOOK[t.id]).filter(Boolean), ...(tribe ? [tribalPlaybook(tribe)] : [])];
  const book = books[0] ?? GOOD_STUFF;
  const colors = identity.map((c) => COLOR_NAME[c]).join('/') || 'colorless';

  const withRole = (role: Role) => byQuality(nonland.filter((c) => rolesOf(c).includes(role)));
  const ramp = withRole('ramp');
  const cheapRamp = ramp.filter((c) => c.cmc <= 2);
  const draw = withRole('draw');
  const removal = byQuality(nonland.filter((c) => rolesOf(c).some((r) => r === 'removal' || r === 'counter')));
  const wipes = withRole('wipe');
  const protection = withRole('protection');
  const finishers = withRole('finisher');
  const payoffs = byQuality(nonland.filter((c) => books.some((b) => b.payoff?.test(lc(c.oracle_text)))));
  const drains = nonland.filter((c) => /each opponent loses \d+ life|deals \d+ damage to each opponent/.test(lc(c.oracle_text)));
  const altWins = nonland.filter((c) => /you win the game/.test(lc(c.oracle_text)));
  const creatures = nonland.filter(isCreature);
  const speed = stats.avgCmc < 2.8 ? 'fast' : stats.avgCmc <= 3.5 ? 'medium' : 'slow';

  const lines: string[] = [];
  const push = (...l: string[]) => lines.push(...l);

  push(`# ${deck.name}`, '');
  if (commander) {
    push(`**Commander:** ${commanders.map((c) => c.name).join(' & ')}  `);
    push(`**Colors:** ${identity.length ? identity.map((c) => COLOR_NAME[c]).join(', ') : 'Colorless'}  `);
  }
  push(`**Target bracket:** ${bracket} – ${BRACKETS[bracket].name}  `);
  push(`**Rules check:** fits bracket ${stats.bracket.bracket} (${BRACKETS[stats.bracket.bracket].name}) — ${stats.bracket.reasons.join(', ')}  `);
  push(`**Cards:** ${stats.total} · **Lands:** ${stats.lands} · **Average mana value:** ${stats.avgCmc}`);
  if (stats.price) push(`  \n**Estimated value:** $${stats.price.toFixed(2)} (Scryfall prices)`);
  push('');

  // --- In short
  const planWords = books.length ? joinList(books.slice(0, 2).map((b) => b.goal)) : GOOD_STUFF.goal;
  push(`> **In short:** ${commander ? `${commander.name} leads a ${colors} deck that wants to ${planWords}.` : `This deck wants to ${planWords}.`} ${book.wins}`, '');

  // --- The idea (descriptive decks)
  if (description) {
    const onTheme = ninetyNine.filter((c) => fits(fitScore(c.card, description)));
    push('## The idea', '');
    push(`This deck was built from a description:`, '');
    push(`> ${deck.description!.replace(/\n+/g, ' ')}`, '');
    const typeNames = description.creatureTypes.slice(0, 8).map(pluralType);
    push(
      `**${onTheme.length} of the ${ninetyNine.reduce((t, c) => t + c.quantity, 0)} cards** match it${typeNames.length ? ` — the creature base is ${joinList(typeNames)}${description.creatureTypes.length > 8 ? ' and similar types' : ''}` : ''}${description.onlyTypes ? ', and every creature is one of those types' : ''}. The theme comes first; the playstyle below was chosen because it is what those on-theme cards do best together, and the rest of the deck (ramp, card draw, removal) is there to support it.`,
      '',
    );
  }

  // --- Main goal
  push('## Main goal', '');
  if (commander) {
    push(
      `This deck wants to **${planWords}**. ${book.engine}`,
      '',
      `**${commander.name}** is the centerpiece: ${commanderRole(commander, themes, tribe)} Cast it early, keep it alive, and build the rest of your turns around what it rewards.`,
      '',
    );
    push(`> **${commander.name}:** ${commander.oracle_text.replace(/\n/g, ' ')}`, '');
  } else {
    push(`This deck wants to **${planWords}**. ${book.engine}`, '');
  }

  push('### How the deck wins', '');
  const wins: string[] = [];
  wins.push(`- **${book.wins}**${payoffs.length ? ` Key pieces: ${named(payoffs, 3)}.` : ''}`);
  if (finishers.length) wins.push(`- **Finishers** that end the game once they land: ${named(byQuality(finishers), 4)}.`);
  if (drains.length) wins.push(`- **Direct damage / life loss** to every opponent: ${named(drains, 3)}.`);
  if (altWins.length) wins.push(`- **Alternate win:** ${named(altWins, 2)}.`);
  if (themes.some((t) => t.id === 'voltron') && commander) wins.push(`- **Commander damage:** 21 combat damage from ${commander.name} eliminates a player.`);
  if (!finishers.length && !drains.length && creatures.length >= 20) wins.push(`- **Combat:** ${creatures.length} creatures, so the backup plan is simply attacking once blockers are gone.`);
  push(...wins, '');

  push('### What each part of the deck does', '');
  push('| Job | Count | Best examples |', '|---|---|---|');
  const jobs: Array<[string, Card[]]> = [
    ['Ramp (more mana, sooner)', ramp],
    ['Card draw (keep your hand full)', draw],
    ['Removal & counters (answer threats)', removal],
    ['Board wipes (reset when behind)', wipes],
    ['Protection (keep key cards alive)', protection],
    ['Theme payoffs (how you win)', payoffs],
  ];
  for (const [label, list] of jobs) if (list.length) push(`| ${label} | ${list.length} | ${list.slice(0, 3).map((c) => c.name).join(', ')} |`);
  push(`| Lands | ${stats.lands} | — |`, '');

  // --- How to play
  push('## How to play it', '');
  push(
    `The deck is **${speed}** (average mana value ${stats.avgCmc}). ${speed === 'fast' ? 'Make the most of quick starts and keep the pressure on.' : speed === 'slow' ? 'Survive the early turns; your late game is stronger than most.' : 'Develop steadily and pick the right turn to commit.'}`,
    '',
  );

  push('### 1. Opening hand & mulligan', '');
  push(
    `- **Keep** a 7-card hand with **3–4 lands**, or **2 lands plus cheap ramp**${cheapRamp.length ? ` (${named(cheapRamp, 3)})` : ''}.`,
    `- **Mulligan** hands with 0–1 or 6+ lands, or with nothing to do before turn 4.`,
    `- **Bonus points** for an early piece of the plan${payoffs.length ? ` such as ${named(payoffs.filter((c) => c.cmc <= 3), 2) || named(payoffs, 1)}` : ''} or a card draw spell.`,
    `- The deck runs ${stats.lands} lands and ${ramp.length} ramp cards, so most 3-land hands work out.`,
    '',
  );

  push('### 2. Early game (turns 1–3)', '');
  const castTurn = commander ? Math.max(1, Math.round(commander.cmc) - (cheapRamp.length >= 4 ? 1 : 0)) : 0;
  push(
    `- ${book.early}`,
    `- ${cheapRamp.length ? `Your best turn-1/2 plays are ${named(cheapRamp, 3)}.` : 'Play a land every turn and use your mana on the cheapest useful spells.'}`,
    commander
      ? `- **${commander.name}** costs ${commander.cmc}. ${commander.cmc <= 4 ? `Aim to cast it on turn ${castTurn}${castTurn < commander.cmc ? ' with a ramp piece' : ''}.` : `With ramp you can cast it around turn ${castTurn}; until then, set up.`}`
      : '- Develop your mana and card draw.',
    '',
  );

  push('### 3. Mid game (turns 4–6)', '');
  push(`- ${book.mid}`);
  if (books[1]) push(`- Second angle: ${books[1].mid}`);
  if (payoffs.length) push(`- Your most important cards here: ${named(payoffs, 4)}. Protect them once they're down.`);
  if (draw.length) push(`- Keep your hand full with ${named(draw, 3)}.`);
  push('');

  push('### 4. Closing the game', '');
  push(`- ${book.close}`);
  if (finishers.length) push(`- Turn the corner with ${named(byQuality(finishers), 3)}.`);
  push('- Attack the player who is least able to stop you, not just the one with the most life.', '');

  push('### 5. Using your interaction', '');
  push(
    `- You have **${removal.length}** removal/counter spells${removal.length ? ` (${named(removal, 3)})` : ''}. Save them for threats that would **beat you** or **stop your plan** — not for the first creature you see.`,
    wipes.length
      ? `- **${wipes.length} board wipe${wipes.length > 1 ? 's' : ''}** (${named(wipes, 2)}): use ${wipes.length > 1 ? 'them' : 'it'} when you are behind on board, ideally right after you have a card or two in hand to rebuild.${themes.some((t) => t.id === 'tokens' || t.id === 'combat') ? ' Your deck usually has the biggest board, so wipes are a last resort.' : ''}`
      : '- No board wipes: if an opponent builds a big board, race them or remove their key engine piece instead.',
    commander
      ? `- **Protecting ${commander.name}:** ${protection.length ? `use ${named(protection, 2)} in response to removal.` : 'hold it back if a wipe looks likely; each recast costs 2 more.'} Don't recast it more than twice unless the game depends on it.`
      : '',
    '',
  );

  push('### Common mistakes to avoid', '');
  for (const a of [...new Set(books.flatMap((b) => b.avoid).concat(GOOD_STUFF.avoid))].slice(0, 4)) push(`- ${a}`);
  push('');

  // --- Key cards
  const key = ninetyNine
    .filter((c) => !isLand(c.card))
    .map((c) => ({ c, s: themeMatches(c.card, themes, tribe).length * 3 + quality(c.card) + (payoffs.includes(c.card) ? 3 : 0) + (description && fits(fitScore(c.card, description)) ? 2 : 0) }))
    .sort((a, b) => b.s - a.s)
    .slice(0, 10);
  if (key.length) {
    push('## Key cards', '');
    for (const { c } of key) push(`- **${c.name}** — ${whyCard(c.card, themes, tribe, description)}`);
    push('');
  }

  // --- Stats
  push('## Stats', '', '### Mana curve (nonland)', '', '```');
  const maxCurve = Math.max(...stats.curve);
  stats.curve.forEach((n, i) => lines.push(`${i === 7 ? '7+' : ` ${i}`} | ${bar(n, maxCurve)} ${n}`));
  push('```', '', '### Card types', '', '| Type | Count |', '|---|---|');
  for (const [t, n] of Object.entries(stats.types).sort((a, b) => b[1] - a[1])) push(`| ${t} | ${n} |`);
  push('', '### Roles', '', '| Role | Count |', '|---|---|');
  for (const r of roleSummary(stats.roles)) push(`| ${r.label} | ${r.count} |`);
  push('');
  if (identity.length) {
    push('### Color requirements', '', '| Color | Pips in costs | Mana sources |', '|---|---|---|');
    for (const c of identity) push(`| ${COLOR_NAME[c]} | ${stats.pips[c]} | ${stats.sources[c]} |`);
    push('');
  }
  if (stats.bracket.gameChangers.length) push(`**Game Changers:** ${stats.bracket.gameChangers.join(', ')}`, '');

  // --- Upgrades
  if (deck.upgrades?.length) {
    push('## Suggested upgrades', '', '| Add | Cut | Why |', '|---|---|---|');
    for (const u of deck.upgrades) push(`| ${u.add.name} | ${u.cut ?? '—'} | ${u.reason} |`);
    push('');
  }

  // --- Decklist
  push('## Decklist', '');
  const groups = new Map<string, ResolvedCard[]>();
  for (const c of main) {
    const g = c.category ?? 'Other';
    groups.set(g, [...(groups.get(g) ?? []), c]);
  }
  for (const [g, list] of groups) {
    push(`**${g}** (${list.reduce((t, c) => t + c.quantity, 0)})  `);
    for (const c of list.sort((a, b) => a.name.localeCompare(b.name))) push(`${c.quantity} ${c.name}  `);
    push('');
  }
  if (deck.notes) push('## Notes', '', deck.notes);
  return lines.join('\n');
}

/** What the commander does for the deck, in a sentence. */
function commanderRole(c: Card, themes: Theme[], tribe?: string): string {
  const t = lc(c.oracle_text);
  const does: string[] = [];
  if (/draw/.test(t)) does.push('draws you cards');
  if (/create[^.]*token/.test(t)) does.push('makes tokens');
  if (/\+1\/\+1 counter/.test(t)) does.push('hands out +1/+1 counters');
  if (/from your graveyard/.test(t)) does.push('brings cards back from your graveyard');
  if (/each opponent loses|deals \d+ damage to each opponent/.test(t)) does.push('drains your opponents');
  if (/add \{|additional land|search your library for [^.]*land/.test(t)) does.push('ramps your mana');
  if (/(destroy|exile) target|deals (\d+|x) damage to (any target|target creature)/.test(t)) does.push('removes threats');
  if (/whenever [^.]* attacks/.test(t)) does.push('rewards attacking');
  if (tribe) does.push(`pays you off for playing ${pluralType(tribe)}`);
  const themeText = themes.length ? ` It is the reason the deck is built around ${joinList(themes.map((x) => x.label))}.` : '';
  return does.length ? `it ${joinList(does.slice(0, 3))}.${themeText}` : `it is a strong card that the rest of the deck supports.${themeText}`;
}
