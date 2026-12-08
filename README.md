# MTG Deckbuilder

Scan your Magic: The Gathering collection with your phone, sort it into folders, and build
Commander decks from the cards you own. You can build decks yourself, or let the Deck Maker
suggest them for a chosen bracket and/or commander. Decks export to Archidekt (for playtesting),
Moxfield and MTG Arena, and come with a generated primer.

The app is a single **installable web app (PWA)**. The same build runs as the phone app
(open it in the phone's browser → *Add to Home Screen*) and as the website.

## Features

| Step | What it does |
|---|---|
| **Scan** | Uses the phone camera with a card-shaped guide. It reads the set code and collector number at the bottom of the card (exact printing), or the card name as a fallback, using on-device OCR (Tesseract.js) and [Scryfall](https://scryfall.com/docs/api). Each scan goes into the folder you choose. You can tap to scan, turn on *Auto-add* for fast bulk scanning, use the flashlight, fix the printing, undo, upload a photo or search by name. |
| **Collection** | Folders ("binders"), quantities, foil, condition, moving cards between folders, search, and value from Scryfall prices. You can also import pasted lists or Moxfield/Archidekt CSVs. |
| **Build your own** | A deck editor with commander, cards grouped by role, maybeboard, a mana curve, role counts, a bracket rules check and Game Changer flags. Cards you don't own are marked. |
| **Deck Maker** | Pick a bracket (1 Exhibition … 5 cEDH). Then pick a commander, or let it rank the commanders in your collection by how good a deck you can build for them. It builds a 100-card deck from your cards: the right land count for the bracket, quotas for ramp, draw, removal and wipes, then the cards that best fit the commander's themes. It respects bracket limits (Game Changers, mass land denial, extra turns, known two-card combos). |
| **Upgrade picks** | 10 cards **outside** your collection that would improve the deck, each with a reason and a suggested card to cut, plus a one-tap *Swap* button. |
| **Primer** | The deck's main goal, how to play it, key cards, mana curve, card types, roles, color requirements, the bracket check and the upgrade list. You can copy it as Markdown, download it, or print/save it as a PDF. |
| **Export** | **Deck:** Archidekt text (with categories; the commander is marked), Moxfield text, MTG Arena text (Brawl format; warns about cards not on Arena), CSV. **Collection:** Moxfield CSV, Archidekt CSV, plain text list to paste. **Backup:** JSON backup and restore. |

### How the Deck Maker decides

1. **Themes:** the commander's rules text is matched against 13 themes (tokens, +1/+1 counters,
   graveyard, aristocrats, artifacts, enchantments, spellslinger, lifegain, landfall, voltron,
   combat, draw-matters, blink) and creature types ("other Elves you control" → Elf tribal).
   You can override the themes in *More options*.
2. **Card score:** theme matches + popularity (Scryfall's EDHREC rank, weighted more in higher
   brackets) + a bonus for doing a role + a curve penalty for 6+ mana cards.
3. **Template:** lands, ramp, card draw, removal and board-wipe targets for each bracket
   (`ROLE_TARGETS` in `src/lib/deckBuilder.ts`). Role slots are filled first, then the rest goes
   to the highest-scoring cards. Owned nonbasic lands come next, then basic lands split by the
   deck's colored pips.
4. **Brackets:** Game Changer status comes live from Scryfall's `game_changer` field.
   Brackets 1–2 allow none and bracket 3 allows up to three. Mass land denial and extra-turn
   cards are blocked below bracket 4. Known two-card combos are kept apart.

### Accounts & sharing

* **Share a deck:** open a deck, choose **🔗 Share**, and copy the link. This link carries the
  deck inside it, so it works for anyone with no account or server. Visitors see the list,
  mana curve and bracket, can copy it for Archidekt, Moxfield or Arena, or save it to their
  own decks.
* **Accounts (optional):** username sign-up with email verification, Google/Apple sign-in,
  short share links under your username, private cloud backup and account deletion. They use
  a free Supabase project. Setup and the privacy design are in **[docs/ACCOUNTS.md](docs/ACCOUNTS.md)**.
  Database security tests live in `supabase/tests`.

## Running it

```bash
npm install
npm run dev        # http://localhost:5173 (also on your LAN, for testing on a phone)
npm test           # unit tests (deck builder, brackets, exports, OCR parsing)
npm run build      # static site in dist/
```

The phone camera needs HTTPS, or `localhost`. To test on a phone, use the deployed site or a
tunnel such as `npx localtunnel --port 5173`.

### Website

`.github/workflows/deploy.yml` runs the tests and publishes the built site (`dist/`) to GitHub Pages
on every push to the repository's default branch. **In *Settings → Pages*, set Source to
"GitHub Actions".** Don't use "Deploy from a branch": that serves the unbuilt source files, which
shows a blank page. The build uses
relative paths and hash routing, so it also works on Netlify, Vercel or any static host.

## Data & privacy

* Everything is stored **on your device** (IndexedDB). Accounts are optional.
* To move data between the phone and the website, use *Export → Download backup / Restore backup*,
  or the cloud backup on the Account page (if accounts are set up).
* With accounts, emails and passwords stay in Supabase's private `auth` schema. Only usernames
  are public. See [docs/ACCOUNTS.md](docs/ACCOUNTS.md).
* Network calls go to `api.scryfall.com` (card data), `cards.scryfall.io` and `svgs.scryfall.io`
  (images), and to jsDelivr/tessdata, which serve the OCR engine and its English language data
  (downloaded once, then cached).

## Project layout

```
src/lib/
  scryfall.ts     Scryfall client (rate-limited) → trimmed Card objects
  db.ts           Dexie/IndexedDB: cards, folders, collection entries, decks, backup
  ocr.ts          camera-frame crops, binarization, Tesseract worker
  identify.ts     OCR text → card (set+number first, fuzzy name fallback)
  analysis.ts     role detection (ramp/draw/removal/…), themes, tribes
  brackets.ts     Commander Brackets rules + bracket evaluation
  deckBuilder.ts  deck generation + commander suggestions (pure, tested)
  upgrades.ts     Scryfall queries for the 10 "cards to buy" + swap pairing
  stats.ts        curve, types, pips/sources, roles, price
  primer.ts       Markdown primer generator
  exporters.ts    Moxfield/Archidekt/Arena/CSV exports, list & CSV import parsing
src/pages/        Collection, Folder, Scan, Decks, Deck editor, Deck Maker, Primer, Export
tests/            Vitest unit tests
```

## Known limitations / next steps

* **Archidekt playtest:** Archidekt has no public "create deck" API. The button copies an
  Archidekt-format list and opens Archidekt. Paste it into *New deck → Import*, then hit
  *Playtest*.
* **Scanning:** OCR works best with flat cards in even light. The set code + collector number
  path needs cards printed from 2014 onward. Older cards fall back to name matching, so check the
  printing. Foil glare and non-English cards are harder. A future option is image-hash matching
  against Scryfall art for faster, more robust recognition.
* **Combo detection** uses a short built-in list. The full database is at
  [Commander Spellbook](https://commanderspellbook.com/), which could be integrated next.
* **Sync:** cloud backup is a manual save/restore (latest save wins), not live sync.
* **Native app:** the PWA can be wrapped with Capacitor for App Store / Play Store builds when
  needed.
* **Card data source:** card data and images come from Scryfall. Please follow their
  [API guidelines](https://scryfall.com/docs/api).
