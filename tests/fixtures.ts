import type { Card, Color } from '../src/lib/types';

let n = 0;
export function mk(p: Partial<Card> & { name: string }): Card {
  n++;
  return {
    id: p.id ?? `id-${n}`,
    oracle_id: p.oracle_id ?? `o-${p.name}`,
    set: 'tst',
    set_name: 'Test Set',
    collector_number: String(n),
    lang: 'en',
    mana_cost: '',
    cmc: 0,
    type_line: 'Creature — Human',
    oracle_text: '',
    colors: [],
    color_identity: [],
    keywords: [],
    legal_commander: true,
    game_changer: false,
    games: ['paper', 'arena'],
    rarity: 'common',
    fetched_at: 0,
    ...p,
  };
}

const G: Color[] = ['G'];
const BG: Color[] = ['B', 'G'];

export const commanders = {
  meren: mk({
    name: 'Meren of Clan Nel Toth',
    mana_cost: '{2}{B}{G}',
    cmc: 4,
    type_line: 'Legendary Creature — Human Shaman',
    oracle_text:
      "Whenever another creature you control dies, you get an experience counter.\nAt the beginning of your end step, choose target creature card in your graveyard. If that card's mana value is less than or equal to the number of experience counters you have, return it to the battlefield. Otherwise, put it into your hand.",
    color_identity: BG,
    edhrec_rank: 900,
  }),
  lathril: mk({
    name: 'Lathril, Blade of the Elves',
    mana_cost: '{2}{B}{G}',
    cmc: 4,
    type_line: 'Legendary Creature — Elf Noble',
    oracle_text:
      'Menace\nWhenever Lathril, Blade of the Elves deals combat damage to a player, create that many 1/1 green Elf Warrior creature tokens.\n{T}, Tap ten untapped Elves you control: Each opponent loses 10 life and you gain 10 life.',
    color_identity: BG,
    edhrec_rank: 1500,
  }),
};

export const pool: Card[] = [
  commanders.meren,
  commanders.lathril,
  mk({ name: 'Sol Ring', type_line: 'Artifact', mana_cost: '{1}', cmc: 1, oracle_text: '{T}: Add {C}{C}.', edhrec_rank: 1, produced_mana: [] }),
  mk({ name: 'Cultivate', type_line: 'Sorcery', mana_cost: '{2}{G}', cmc: 3, color_identity: G, oracle_text: 'Search your library for up to two basic land cards, reveal those cards, put one onto the battlefield tapped and the other into your hand, then shuffle.', edhrec_rank: 20 }),
  mk({ name: 'Llanowar Elves', type_line: 'Creature — Elf Druid', mana_cost: '{G}', cmc: 1, color_identity: G, oracle_text: '{T}: Add {G}.', edhrec_rank: 100 }),
  mk({ name: 'Harmonize', type_line: 'Sorcery', mana_cost: '{2}{G}{G}', cmc: 4, color_identity: G, oracle_text: 'Draw three cards.', edhrec_rank: 400 }),
  mk({ name: 'Murder', type_line: 'Instant', mana_cost: '{1}{B}{B}', cmc: 3, color_identity: ['B'], oracle_text: 'Destroy target creature.', edhrec_rank: 600 }),
  mk({ name: 'Damnation', type_line: 'Sorcery', mana_cost: '{2}{B}{B}', cmc: 4, color_identity: ['B'], oracle_text: 'Destroy all creatures. They can\'t be regenerated.', edhrec_rank: 300 }),
  mk({ name: 'Viscera Seer', type_line: 'Creature — Vampire Wizard', mana_cost: '{B}', cmc: 1, color_identity: ['B'], oracle_text: 'Sacrifice a creature: Scry 1.', edhrec_rank: 200 }),
  mk({ name: 'Blood Artist', type_line: 'Creature — Vampire', mana_cost: '{1}{B}', cmc: 2, color_identity: ['B'], oracle_text: 'Whenever Blood Artist or another creature dies, target player loses 1 life and you gain 1 life.', edhrec_rank: 150 }),
  mk({ name: 'Elvish Archdruid', type_line: 'Creature — Elf Druid', mana_cost: '{1}{G}{G}', cmc: 3, color_identity: G, oracle_text: 'Other Elf creatures you control get +1/+1.\n{T}: Add {G} for each Elf you control.', edhrec_rank: 700 }),
  mk({ name: 'Demonic Tutor', type_line: 'Sorcery', mana_cost: '{1}{B}', cmc: 2, color_identity: ['B'], oracle_text: 'Search your library for a card, put that card into your hand, then shuffle.', edhrec_rank: 50, game_changer: true }),
  mk({ name: 'Armageddon', type_line: 'Sorcery', mana_cost: '{3}{W}', cmc: 4, color_identity: ['W'], oracle_text: 'Destroy all lands.', edhrec_rank: 3000 }),
  mk({ name: 'Ravages of War', type_line: 'Sorcery', mana_cost: '{3}{B}', cmc: 4, color_identity: ['B'], oracle_text: 'Destroy all lands.', edhrec_rank: 5000 }),
  mk({ name: 'Overgrown Tomb', type_line: 'Land — Swamp Forest', oracle_text: '({T}: Add {B} or {G}.)', color_identity: BG, produced_mana: ['B', 'G'], edhrec_rank: 120 }),
  mk({ name: 'Lightning Bolt', type_line: 'Instant', mana_cost: '{R}', cmc: 1, color_identity: ['R'], oracle_text: 'Lightning Bolt deals 3 damage to any target.', edhrec_rank: 80 }),
  mk({ name: 'Forest', type_line: 'Basic Land — Forest', oracle_text: '({T}: Add {G}.)', color_identity: G, produced_mana: ['G'] }),
];
