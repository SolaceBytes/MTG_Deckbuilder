import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as scryfall from '../src/lib/scryfall';
import { csvToList } from '../src/lib/exporters';

const raw = (name: string, set = 'tst', cn = '1', faces?: string[]) => ({
  id: `${set}-${cn}`,
  oracle_id: `o-${name}`,
  name,
  set,
  set_name: 'Test',
  collector_number: cn,
  type_line: 'Creature',
  legalities: { commander: 'legal' },
  card_faces: faces?.map((f) => ({ name: f, type_line: 'Creature' })),
});

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

let fetchMock: ReturnType<typeof vi.fn>;
beforeEach(() => {
  Object.assign(scryfall.pacing, { fastGapMs: 0, slowGapMs: 0, retryBaseMs: 1 });
  fetchMock = vi.fn();
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => vi.unstubAllGlobals());

const DELVER = 'Delver of Secrets // Insectile Aberration';

describe('double-faced names', () => {
  it('splits and matches face names', () => {
    expect(scryfall.faceNames(DELVER)).toEqual(['Delver of Secrets', 'Insectile Aberration']);
    expect(scryfall.faceNames('Fire/Ice')).toEqual(['Fire', 'Ice']);
    expect(scryfall.faceNames('Sol Ring')).toEqual(['Sol Ring']);
    expect(scryfall.nameMatches(DELVER, 'insectile')).toBe(true);
    expect(scryfall.nameMatches(DELVER, 'Delver of Secrets // Insectile Aberration')).toBe(true);
    expect(scryfall.nameMatches(DELVER, 'Delver of Secrets // Insectile Abberation')).toBe(true); // typo in one face
    expect(scryfall.nameMatches(DELVER, 'Sol Ring')).toBe(false);
    expect(scryfall.sameCardName(DELVER, 'Insectile Aberration')).toBe(true);
    expect(scryfall.sameCardName(DELVER, 'delver of secrets')).toBe(true);
  });

  it('looks up "A // B" by the front face, then the back face', async () => {
    fetchMock
      .mockResolvedValueOnce(json(404, { details: 'No cards found' }))
      .mockResolvedValueOnce(json(200, raw(DELVER, 'isd', '51', ['Delver of Secrets', 'Insectile Aberration'])));
    const card = await scryfall.cardByName('Delvr of Secrets // Insectile Aberration');
    expect(card.name).toBe(DELVER);
    const urls = fetchMock.mock.calls.map((c) => decodeURIComponent(String(c[0]).replace(/\+/g, ' ')));
    expect(urls[0]).toContain('fuzzy=Delvr of Secrets');
    expect(urls[1]).toContain('fuzzy=Insectile Aberration');
    expect(urls.every((u) => !u.includes(' // '))).toBe(true);
  });

  it('autocompletes one face at a time', async () => {
    fetchMock.mockResolvedValueOnce(json(200, { data: [] })).mockResolvedValueOnce(json(200, { data: [DELVER] }));
    expect(await scryfall.autocomplete('Delverr // Insectile')).toEqual([DELVER]);
    expect(decodeURIComponent(String(fetchMock.mock.calls[0][0]))).toMatch(/q=Delverr$/);
  });
});

describe('lookupMany (CSV / list import)', () => {
  it('retries after a rate limit (429) and after a network failure', async () => {
    fetchMock
      .mockResolvedValueOnce(json(429, { details: 'Too many requests' }))
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockResolvedValueOnce(json(200, { data: [raw('Sol Ring', 'cmm', '410')], not_found: [] }));
    const { cards, errors } = await scryfall.lookupMany([{ set: 'cmm', collector_number: '410' }]);
    expect(cards[0]?.name).toBe('Sol Ring');
    expect(errors).toEqual([]);
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it('gives up with a clear message instead of "Failed to fetch", keeping found cards', async () => {
    const ids = Array.from({ length: 80 }, (_, i) => ({ name: `Card ${i}` }));
    fetchMock
      .mockResolvedValueOnce(json(200, { data: ids.slice(0, 75).map((x, i) => raw(x.name, 'tst', String(i))), not_found: [] }))
      .mockRejectedValue(new TypeError('Failed to fetch'));
    const { cards, errors } = await scryfall.lookupMany(ids);
    expect(cards.filter(Boolean)).toHaveLength(75);
    expect(errors[0]).toMatch(/Couldn't reach Scryfall/);
    expect(errors.join()).not.toMatch(/Failed to fetch/);
  });

  it('sends one face for "A // B", aligns results, and falls back to fuzzy name lookup', async () => {
    fetchMock
      .mockImplementationOnce(async (_url: string, init: RequestInit) => {
        const body = JSON.parse(String(init.body));
        expect(body.identifiers).toEqual([
          { name: 'Delver of Secrets' },
          { name: 'Sol Rnig' },
          { set: 'zzz', collector_number: '9' },
        ]);
        expect(JSON.stringify(body)).not.toContain('fallbackName');
        return json(200, { data: [raw(DELVER, 'isd', '51', ['Delver of Secrets', 'Insectile Aberration'])], not_found: [{ name: 'Sol Rnig' }] });
      })
      .mockResolvedValueOnce(json(200, raw('Sol Ring', 'cmm', '410'))) // fuzzy "Sol Rnig"
      .mockResolvedValueOnce(json(404, { details: 'not found' })) // "Arcane Signet" in set zzz
      .mockResolvedValueOnce(json(200, raw('Arcane Signet', 'cmm', '1'))); // any printing
    const { cards } = await scryfall.lookupMany([
      { name: DELVER },
      { name: 'Sol Rnig' },
      { set: 'zzz', collector_number: '9', fallbackName: 'Arcane Signet' },
    ]);
    expect(cards.map((c) => c?.name)).toEqual([DELVER, 'Sol Ring', 'Arcane Signet']);
  });
});

describe('CSV parsing', () => {
  it('handles a byte-order mark and double-faced names', () => {
    const csv = '﻿"Count","Name","Edition","Collector Number"\r\n"2","Delver of Secrets // Insectile Aberration","isd","51"\r\n';
    expect(csvToList(csv)).toBe('2 Delver of Secrets // Insectile Aberration (isd) 51');
  });
});
