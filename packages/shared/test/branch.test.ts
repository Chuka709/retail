import { describe, expect, it } from 'vitest';
import {
  assignmentSchema,
  branchSchema,
  deviceSchema,
  endOfDayUlaanbaatar,
  nextCode,
  parseMapLink,
} from '../src/schemas/branch';

describe('parseMapLink', () => {
  it('Google Maps-ийн @lat,lng холбоос', () => {
    expect(parseMapLink('https://www.google.com/maps/@47.9184676,106.9177016,15z')).toEqual({
      lat: 47.918468,
      lng: 106.917702,
    });
  });
  it('газрын тэмдэглэгээ !3d!4d нь @-аас илүү нарийн', () => {
    const url =
      'https://www.google.com/maps/place/State+Department+Store/@47.917,106.90,17z/data=!3m1!4b1!4m6!3m5!1s0x0:0x0!8m2!3d47.9182!4d106.9047';
    expect(parseMapLink(url)).toEqual({ lat: 47.9182, lng: 106.9047 });
  });
  it('?q=lat,lng ба энгийн текст', () => {
    expect(parseMapLink('https://maps.google.com/?q=47.92,106.91')).toEqual({ lat: 47.92, lng: 106.91 });
    expect(parseMapLink('https://maps.google.com/?q=47.92,%20106.91')).toEqual({ lat: 47.92, lng: 106.91 });
    expect(parseMapLink(' 49.486, 105.922 ')).toEqual({ lat: 49.486, lng: 105.922 });
  });
  it('Монголоос гадуур, богино холбоос, хог → null', () => {
    expect(parseMapLink('40.7128, -74.0060')).toBeNull();
    expect(parseMapLink('https://maps.app.goo.gl/AbCdEf123')).toBeNull();
    expect(parseMapLink('%E0%A4%A')).toBeNull();
    expect(parseMapLink('')).toBeNull();
  });
});

describe('branchSchema', () => {
  const base = { code: 's01', name: 'Төв салбар' };
  it('код том үсэг, утас +976, координат бөөрөнхийлнө', () => {
    const r = branchSchema.parse({ ...base, phone: '99112233', lat: '47.91846761', lng: '106.9177' });
    expect(r.code).toBe('S01');
    expect(r.phone).toBe('+97699112233');
    expect(r.lat).toBe(47.918468);
    expect(r.kind).toBe('store');
  });
  it('координат хосоороо, Монголын хүрээнд', () => {
    expect(branchSchema.safeParse({ ...base, lat: '47.9', lng: '' }).success).toBe(false);
    expect(branchSchema.safeParse({ ...base, lat: '30', lng: '106' }).success).toBe(false);
    expect(branchSchema.safeParse({ ...base, lat: '', lng: '' }).success).toBe(true);
  });
  it('код буруу', () => {
    expect(branchSchema.safeParse({ ...base, code: 'S-01' }).success).toBe(false);
    expect(branchSchema.safeParse({ ...base, code: 'TOOLONG1' }).success).toBe(false);
  });
});

describe('deviceSchema', () => {
  it('код 1–4 тэмдэгт', () => {
    expect(deviceSchema.parse({ code: 'k1', name: 'Касс 1' }).code).toBe('K1');
    expect(deviceSchema.safeParse({ code: 'K12345', name: 'Касс' }).success).toBe(false);
  });
});

describe('assignmentSchema', () => {
  const ids = { membershipId: '0e000000-0000-4000-8000-0000000000a2', roleId: '0e000000-0000-4000-8000-0000000000a3' };
  const branchId = '0e000000-0000-4000-8000-0000000000b1';
  it('хүрээнээс бусад id-г хаяна, хугацааг өдрийн төгсгөл болгоно', () => {
    const r = assignmentSchema.parse({ ...ids, scope: 'branch', branchId, regionId: branchId, until: '2027-01-31' });
    expect(r.branchId).toBe(branchId);
    expect(r.regionId).toBeUndefined();
    expect(r.validUntil).toBe('2027-01-31T23:59:59+08:00');
    const org = assignmentSchema.parse({ ...ids, scope: 'org', branchId });
    expect(org.branchId).toBeUndefined();
    expect(org.validUntil).toBeUndefined();
  });
  it('салбарын хүрээнд салбар заавал', () => {
    expect(assignmentSchema.safeParse({ ...ids, scope: 'branch' }).success).toBe(false);
  });
  it('өдрийн төгсгөл UTC-ээр 15:59', () => {
    expect(new Date(endOfDayUlaanbaatar('2027-01-31')).toISOString()).toBe('2027-01-31T15:59:59.000Z');
  });
});

describe('nextCode', () => {
  it('чөлөөт дараагийн код', () => {
    expect(nextCode('S', [], 2)).toBe('S01');
    expect(nextCode('S', ['S01', 's02', 'S04'], 2)).toBe('S03');
    expect(nextCode('K', ['K1'], 1)).toBe('K2');
  });
});
