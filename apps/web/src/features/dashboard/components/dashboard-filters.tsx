'use client';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useId, useState, useTransition } from 'react';
import { Button } from '@/components/ui/button';
import { Input, Select } from '@/components/ui/input';
import { cn } from '@/lib/cn';
import { type DashParams, dashQuery, PRESETS, type Preset } from '../lib/params';

/**
 * Хугацаа, салбарын шүүлтүүр (нэг мөрөнд, графикуудын дээр). URL-д хадгална — хуваалцаж, буцаж болно.
 * JS-гүй үед энгийн GET маягтаар ажиллана.
 */
export function DashboardFilters({
  base,
  params,
  branches,
  from,
  to,
}: {
  base: string;
  params: DashParams;
  branches: { id: string; label: string }[];
  /** Одоо харуулж буй муж (preset-ийг DB тооцсон) — «Огноо сонгох»-ын анхны утга. */
  from: string;
  to: string;
}) {
  const t = useTranslations('dashboard');
  const router = useRouter();
  const [pending, start] = useTransition();
  const id = useId();
  const [preset, setPreset] = useState<Preset>(params.preset);
  const [range, setRange] = useState({ from: params.from || from, to: params.to || to });

  const go = (next: Partial<DashParams>) => {
    const q = dashQuery({ ...params, ...next });
    start(() => router.push(`${base}${q}`, { scroll: false }));
  };

  return (
    <form
      action={base}
      method="get"
      className={cn('flex flex-wrap items-end gap-3', pending && 'opacity-70')}
      aria-busy={pending}
      onSubmit={(e) => {
        e.preventDefault();
        go({ preset: 'custom', from: range.from, to: range.to });
      }}
    >
      <label htmlFor={`${id}-range`} className="flex min-w-40 flex-1 flex-col gap-1 text-sm sm:flex-none">
        <span className="text-muted">{t('filters.range')}</span>
        <Select
          id={`${id}-range`}
          name="range"
          value={preset}
          className="h-10"
          onChange={(e) => {
            const v = e.target.value as Preset;
            setPreset(v);
            if (v !== 'custom') go({ preset: v, from: '', to: '' });
          }}
        >
          {PRESETS.map((p) => (
            <option key={p} value={p}>
              {t(`presets.${p}`)}
            </option>
          ))}
        </Select>
      </label>
      {preset === 'custom' ? (
        <>
          <label htmlFor={`${id}-from`} className="flex flex-col gap-1 text-sm">
            <span className="text-muted">{t('filters.from')}</span>
            <Input
              type="date"
              id={`${id}-from`}
              name="from"
              required
              value={range.from}
              max={range.to || undefined}
              className="h-10"
              onChange={(e) => setRange((r) => ({ ...r, from: e.target.value }))}
            />
          </label>
          <label htmlFor={`${id}-to`} className="flex flex-col gap-1 text-sm">
            <span className="text-muted">{t('filters.to')}</span>
            <Input
              type="date"
              id={`${id}-to`}
              name="to"
              required
              value={range.to}
              min={range.from || undefined}
              className="h-10"
              onChange={(e) => setRange((r) => ({ ...r, to: e.target.value }))}
            />
          </label>
          <Button type="submit" size="sm" className="h-10">
            {t('filters.apply')}
          </Button>
        </>
      ) : null}
      {branches.length > 1 ? (
        <label htmlFor={`${id}-branch`} className="flex min-w-40 flex-1 flex-col gap-1 text-sm sm:flex-none">
          <span className="text-muted">{t('filters.branch')}</span>
          <Select
            id={`${id}-branch`}
            name="branch"
            value={params.branchId}
            className="h-10"
            onChange={(e) => go({ branchId: e.target.value })}
          >
            <option value="">{t('filters.allBranches')}</option>
            {branches.map((b) => (
              <option key={b.id} value={b.id}>
                {b.label}
              </option>
            ))}
          </Select>
        </label>
      ) : null}
    </form>
  );
}
