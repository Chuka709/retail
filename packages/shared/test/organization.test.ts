import { describe, expect, it } from 'vitest';
import { step1Basics, step2Legal, step3Contacts } from '../src/schemas/organization';

describe('onboarding schemas', () => {
  it('step 1 accepts valid input and rejects reserved slug', () => {
    expect(
      step1Basics.safeParse({ displayName: 'Өглөө Маркет', slug: 'ogloo-market', industry: 'grocery' }).success,
    ).toBe(true);
    const bad = step1Basics.safeParse({ displayName: 'Тест', slug: 'admin', industry: 'grocery' });
    expect(bad.success).toBe(false);
  });
  it('step 2 can be skipped', () => {
    expect(step2Legal.safeParse({ skip: true }).success).toBe(true);
    expect(step2Legal.safeParse({ skip: false }).success).toBe(false);
    expect(step2Legal.safeParse({ skip: false, legalName: 'Өглөө ХХК', registryNo: '1234567' }).success).toBe(true);
  });
  it('step 3 normalises 8-digit phone to +976', () => {
    const r = step3Contacts.parse({ phone: '9911 2233', address: {} });
    expect(r.phone).toBe('+97699112233');
    expect(step3Contacts.safeParse({ phone: '123', address: {} }).success).toBe(false);
  });
});
