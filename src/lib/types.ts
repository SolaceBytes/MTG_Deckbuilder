// Core data model. Card data is a trimmed copy of a Scryfall card object so the
// app works offline once a card has been scanned.

export type Color = 'W' | 'U' | 'B' | 'R' | 'G';
export const COLORS: Color[] = ['W', 'U', 'B', 'R', 'G'];

export interface CardFace {
  name: string;
  mana_cost?: string;
  type_line?: string;
  oracle_text?: string;
  image?: string;
}

/** Trimmed Scryfall card (one specific printing). */
export interface Card {
  id: string; // Scryfall printing id
  oracle_id: string;
  name: string;
  set: string; // set code, e.g. "cmm"
  set_name: string;
  collector_number: string;
  lang: string;
  mana_cost: string;
  cmc: number;
  type_line: string;
  oracle_text: string;
  colors: Color[];
  color_identity: Color[];
  keywords: string[];
  legal_commander: boolean;
  /** Lower = more popular on EDHREC. Used as a rough power/quality signal. */
  edhrec_rank?: number;
  game_changer: boolean;
  /** Games this printing is available in, e.g. ["paper","arena","mtgo"]. */
  games: string[];
  rarity: string;
  image?: string; // normal-size image url
  image_small?: string;
  faces?: CardFace[];
  prices?: { usd?: string | null; usd_foil?: string | null };
  produced_mana?: Color[];
  /** Stored when the record was fetched, to allow refreshing stale data. */
  fetched_at: number;
}

export interface Folder {
  id: string;
  name: string;
  description?: string;
  createdAt: number;
}

export type Condition = 'NM' | 'LP' | 'MP' | 'HP' | 'DMG';

/** One line of the collection: N copies of a printing, in a folder. */
export interface CollectionEntry {
  id: string;
  folderId: string;
  cardId: string;
  quantity: number;
  foil: boolean;
  condition: Condition;
  addedAt: number;
}

export type Board = 'commander' | 'main' | 'maybe';

export interface DeckCard {
  cardId: string;
  name: string;
  quantity: number;
  board: Board;
  /** Role / category label shown in the editor and exported as an Archidekt category. */
  category?: string;
  /**
   * Whether the card was in the collection when it was added. Only a snapshot: what the app
   * shows is worked out live from the collection (see withOwnership in lib/stats.ts).
   */
  missing?: boolean;
}

export interface UpgradeSuggestion {
  add: Card;
  cut?: string; // name of a card in the deck to swap out
  reason: string;
}

export interface Deck {
  id: string;
  name: string;
  format: 'commander';
  bracket?: Bracket;
  cards: DeckCard[];
  /** Up to 10 cards from outside the collection that would improve the deck. */
  upgrades?: UpgradeSuggestion[];
  themes?: string[];
  notes?: string;
  /** The theme the deck was built or updated from in the descriptive deck builder. */
  description?: string;
  createdAt: number;
  updatedAt: number;
  generated?: boolean;
}

/** A saved copy of a deck's card list from just before a change. */
export interface DeckVersion {
  id: string;
  deckId: string;
  at: number;
  /** What the change was, e.g. "Removed Murder" or "Swapped Murder → Go for the Throat". */
  summary: string;
  /** The deck's cards before the change. */
  cards: DeckCard[];
}

/** Commander Brackets (WotC, 2025): 1 Exhibition … 5 cEDH. */
export type Bracket = 1 | 2 | 3 | 4 | 5;
