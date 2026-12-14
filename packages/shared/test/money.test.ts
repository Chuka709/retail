import { describe, expect, it } from 'vitest';
import { add, formatMoney, fromDecimalString, multiply, parseMoney, toDecimalString, toMinor } from '../src/money';

describe('money', () => {
  it('parses user input into integer minor units', () => {
    expect(parseMoney('12500')).toBe(1250000);
    expect(parseMoney('12,500.5')).toBe(1250050);
    expect(parseMoney('12 500₮')).toBe(1250000);
    expect(parseMoney('-3.10')).toBe(-310);
    expect(parseMoney('12.345')).toBeNull();
    expect(parseMoney('abc')).toBeNull();
  });
  it('round-trips numeric strings without float error', () => {
    expect(toDecimalString(fromDecimalString('0.30'))).toBe('0.30');
    expect(add(toMinor(10), toMinor(20))).toBe(30); // 0.10 + 0.20 = 0.30 яг
    expect(toDecimalString(toMinor(-5))).toBe('-0.05');
  });
  it('multiplies by fractional quantity', () => {
    expect(multiply(toMinor(250000), 1.5)).toBe(375000);
    expect(multiply(toMinor(99), 0.333)).toBe(33);
  });
  it('formats for display', () => {
    expect(formatMoney(toMinor(1250000))).toBe('12,500₮');
    expect(formatMoney(toMinor(1250050))).toBe('12,500.50₮');
    expect(formatMoney(toMinor(-100))).toBe('−1₮');
    expect(formatMoney(toMinor(8460000000), { symbol: false })).toBe('84,600,000');
  });
});
