import { describe, expect, it } from 'vitest';
import { cleanTitle, parseCollectorLine, similarity } from '../src/lib/identify';

describe('OCR post-processing', () => {
  it('cleans noisy title text', () => {
    expect(cleanTitle('Sol Ring 1\n')).toBe('Sol Ring');
    expect(cleanTitle('| Llanowar Elves @\n~~')).toBe('Llanowar Elves');
    expect(cleanTitle('Ajani, Mentor of Heroes 3W')).toBe('Ajani, Mentor of Heroes');
    expect(cleanTitle('Lord of the Pit')).toBe('Lord of the Pit');
  });

  it('parses modern collector lines', () => {
    expect(parseCollectorLine('0123/0280 R\nMKM • EN Artist Name')).toEqual({ set: 'mkm', number: '123', lang: 'en' });
    expect(parseCollectorLine('R 0045\nWOE * EN  Some Artist')).toEqual({ set: 'woe', number: '45', lang: 'en' });
    expect(parseCollectorLine('0410 M\nCMM · JP')).toEqual({ set: 'cmm', number: '410', lang: 'ja' });
    expect(parseCollectorLine('Illus. Mark Tedin')).toBeUndefined();
  });

  it('scores name similarity', () => {
    expect(similarity('Sol Rlng', 'Sol Ring')).toBeGreaterThan(0.8);
    expect(similarity('Lightning Bolt', 'Sol Ring')).toBeLessThan(0.4);
  });
});
