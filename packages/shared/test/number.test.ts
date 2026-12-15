import { describe, expect, it } from 'vitest';
import { parseMoney } from '../src/money';
import { caretAfterDigits, formatAmountInput, formatNumber } from '../src/number';

describe('number', () => {
  it('formatNumber мянгатын таслалтай', () => {
    expect(formatNumber(56000)).toBe('56,000');
    expect(formatNumber(1234567)).toBe('1,234,567');
    expect(formatNumber(12)).toBe('12');
    expect(formatNumber(2.5)).toBe('2.5');
  });

  it('formatAmountInput бичих явцад таслал нэмнэ', () => {
    expect(formatAmountInput('56000')).toBe('56,000');
    expect(formatAmountInput('56,0000')).toBe('560,000');
    expect(formatAmountInput('1234.5')).toBe('1,234.5');
    expect(formatAmountInput('1234.567')).toBe('1,234.56');
    expect(formatAmountInput('12.')).toBe('12.');
    expect(formatAmountInput('.5')).toBe('0.5');
    expect(formatAmountInput('00012')).toBe('12');
    expect(formatAmountInput('1a2₮ 3')).toBe('123');
    expect(formatAmountInput('')).toBe('');
  });

  it('форматласан утга parseMoney-оор цэвэр тоо болно', () => {
    expect(parseMoney(formatAmountInput('1250000.5'))).toBe(125000050);
  });

  it('caretAfterDigits курсорыг цифрээр байрлуулна', () => {
    expect(caretAfterDigits('56,000', 2)).toBe(2);
    expect(caretAfterDigits('56,000', 3)).toBe(4);
    expect(caretAfterDigits('56,000', 5)).toBe(6);
    expect(caretAfterDigits('56,000', 0)).toBe(0);
  });
});
