import { describe, expect, it } from 'vitest';
import { isWeakPin, newPassword, normalizeUsername, pinLogin, staffCreate } from '../src/schemas/auth';

describe('isWeakPin', () => {
  it('rejects repeats, sequences and bad format', () => {
    for (const p of ['0000', '1111', '1234', '4321', '123456', '987654', '7890', '12a4', '123', '1234567'])
      expect(isWeakPin(p), p).toBe(true);
  });
  it('accepts ordinary PINs', () => {
    for (const p of ['4827', '582913', '1357', '0042']) expect(isWeakPin(p), p).toBe(false);
  });
});

describe('normalizeUsername', () => {
  it('lowercases Latin and Mongolian Cyrillic', () => {
    expect(normalizeUsername('  Bold ')).toBe('bold');
    expect(normalizeUsername('СарААӨҮ')).toBe('сарааөү');
  });
});

describe('staffCreate', () => {
  it('normalizes username and allows no branch', () => {
    const r = staffCreate.parse({
      displayName: 'Болд',
      username: 'Bold.B',
      pin: '4827',
      role: 'cashier',
      branchId: '',
    });
    expect(r.username).toBe('bold.b');
    expect(r.branchId).toBeUndefined();
  });
  it('rejects weak PIN and admin role', () => {
    expect(staffCreate.safeParse({ displayName: 'Болд', username: 'bold', pin: '1234', role: 'cashier' }).success).toBe(
      false,
    );
    expect(staffCreate.safeParse({ displayName: 'Болд', username: 'bold', pin: '4827', role: 'admin' }).success).toBe(
      false,
    );
  });
  it('rejects spaces in username', () => {
    expect(
      staffCreate.safeParse({ displayName: 'Болд', username: 'bold b', pin: '4827', role: 'cashier' }).success,
    ).toBe(false);
  });
});

describe('pinLogin', () => {
  it('accepts login with any PIN format-wise valid (weakness checked only on set)', () => {
    expect(pinLogin.safeParse({ org: 'Pin-Market', username: 'Bold', pin: '1234' }).success).toBe(true);
    expect(pinLogin.safeParse({ org: 'pin-market', username: 'bold', pin: '12' }).success).toBe(false);
  });
});

describe('newPassword', () => {
  it('requires 8+ chars and matching confirmation', () => {
    expect(newPassword.safeParse({ password: 'short', confirm: 'short' }).success).toBe(false);
    expect(newPassword.safeParse({ password: 'long-enough-1', confirm: 'other' }).success).toBe(false);
    expect(newPassword.safeParse({ password: 'long-enough-1', confirm: 'long-enough-1' }).success).toBe(true);
  });
});
