import { describe, expect, it } from 'vitest';
import { isValidSlug, slugify } from '../src/slug';

describe('slugify', () => {
  it('transliterates Mongolian Cyrillic', () => {
    expect(slugify('Номин Холдинг')).toBe('nomin-holding');
    expect(slugify('Өглөө Маркет')).toBe('ogloo-market');
    expect(slugify('Нарлаг Хүнс ХХК')).toBe('narlag-huns-hhk');
    expect(slugify('Цэцэг & Чимэг')).toBe('tsetseg-chimeg');
  });
  it('trims to 40 chars without trailing dash', () => {
    const s = slugify(`${'а'.repeat(39)} б`);
    expect(s.length).toBeLessThanOrEqual(40);
    expect(s.endsWith('-')).toBe(false);
  });
});

describe('isValidSlug', () => {
  it('matches DB rule', () => {
    expect(isValidSlug('nomin-holding')).toBe(true);
    expect(isValidSlug('abc')).toBe(true);
    expect(isValidSlug('ab')).toBe(false); // DB: 3–40 тэмдэгт
    expect(isValidSlug('a')).toBe(false);
    expect(isValidSlug('-ab')).toBe(false);
    expect(isValidSlug('admin')).toBe(false);
    expect(isValidSlug('Nomin')).toBe(false);
  });
});
