import { wcagContrast } from 'culori/fn';
import { describe, expect, it } from 'vitest';
import { brandCss, buildPalette, SURFACES } from '@/lib/brand/palette';

describe('buildPalette', () => {
  it('keeps a readable brand colour as-is in light mode', () => {
    const p = buildPalette('#2347C8');
    expect(p.light.primary).toBe('#2347c8');
    expect(p.adjusted.light).toBe(false);
    expect(p.light['primary-fg']).toBe('#ffffff');
  });

  it('darkens bright yellow for light mode and keeps it in dark mode', () => {
    const p = buildPalette('#F2B705');
    expect(p.adjusted.light).toBe(true);
    expect(wcagContrast(p.light.primary, SURFACES.light.surface)).toBeGreaterThanOrEqual(4.5);
    expect(wcagContrast(p.light.primary, SURFACES.light.bg)).toBeGreaterThanOrEqual(4.5);
    expect(p.dark.primary).toBe('#f2b705');
    expect(p.dark['primary-fg']).toBe('#14171c');
  });

  it('lightens dark navy for dark mode', () => {
    const p = buildPalette('#0B1F4D');
    expect(p.adjusted.dark).toBe(true);
    expect(wcagContrast(p.dark.primary, SURFACES.dark.surface)).toBeGreaterThanOrEqual(4.5);
  });

  it('button text is readable on primary in both modes', () => {
    for (const c of ['#2347C8', '#F2B705', '#C80815', '#12795A', '#7C3AED', '#00B8D9']) {
      const p = buildPalette(c);
      expect(wcagContrast(p.light.primary, p.light['primary-fg'])).toBeGreaterThanOrEqual(4.5);
      expect(wcagContrast(p.dark.primary, p.dark['primary-fg'])).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('rejects anything that is not #rrggbb', () => {
    expect(() => buildPalette('red')).toThrow();
  });
});

describe('brandCss', () => {
  it('emits only hex custom properties', () => {
    const css = brandCss({ primary: '#2347C8', palette: buildPalette('#2347C8') });
    expect(css).toMatch(/^:root\{(--brand-(light|dark)-[a-z-]+:#[0-9a-f]{6};?)+\}$/);
  });
  it('recomputes when stored palette is tampered with', () => {
    const bad = { primary: '#2347C8', palette: { light: { primary: 'red;}body{display:none' } } };
    expect(brandCss(bad)).not.toContain('display');
  });
  it('returns null without a valid colour', () => {
    expect(brandCss({ primary: 'url(x)' })).toBeNull();
    expect(brandCss(null)).toBeNull();
  });
});
