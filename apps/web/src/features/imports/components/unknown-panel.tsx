'use client';
import { formatNumber } from '@retail/shared/number';
import { LoaderCircle } from 'lucide-react';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { useEffect, useId, useState } from 'react';
import { VariantPicker } from '@/components/patterns/variant-picker';
import { Button } from '@/components/ui/button';
import { Select } from '@/components/ui/input';
import { type UnknownValue, unknownValues } from '../lib/client';
import type { FixOptions } from '../server/queries';

type Replace = { field: 'branch' | 'unit' | 'sku'; from: string; to: string };

/**
 * Файлд байгаа ч байгууллагад олдоогүй салбар, нэгж, барааг нэг дор харуулна.
 * Нэг сонголтыг ижил утгатай бүх алдаатай мөрөнд нэг удаагийн дуудлагаар хэрэглэнэ.
 */
export function UnknownPanel({
  batchId,
  orgId,
  options,
  version,
  busy,
  branchesHref,
  onReplace,
}: {
  batchId: string;
  orgId: string;
  options: FixOptions;
  version: number;
  busy: boolean;
  branchesHref: string;
  onReplace: (r: Replace) => void;
}) {
  const t = useTranslations('imports');
  const [items, setItems] = useState<UnknownValue[] | null>(null);

  // biome-ignore lint/correctness/useExhaustiveDependencies: version нь засварын дараа дахин ачаалах дохио
  useEffect(() => {
    let live = true;
    unknownValues(batchId)
      .then((r) => {
        if (live) setItems(r);
      })
      .catch(() => {
        if (live) setItems([]);
      });
    return () => {
      live = false;
    };
  }, [batchId, version]);

  if (!items || items.length === 0) return null;

  return (
    <section
      aria-labelledby={`${batchId}-unknown`}
      className="flex flex-col gap-3 rounded-sm border border-border-strong bg-surface-sunken p-4"
    >
      <div className="flex flex-col gap-0.5">
        <h2 id={`${batchId}-unknown`} className="text-sm font-medium">
          {t('fix.unknownTitle')}
        </h2>
        <p className="text-sm text-muted">{t('fix.unknownLead')}</p>
        {items.some((x) => x.field === 'branch') ? (
          <p className="text-sm text-muted">
            {t.rich('fix.branchHint', {
              link: (c) => (
                <Link href={branchesHref} className="text-primary underline-offset-2 hover:underline">
                  {c}
                </Link>
              ),
            })}
          </p>
        ) : null}
      </div>
      <ul className="flex flex-col divide-y divide-border">
        {items.map((it) => (
          <UnknownItem
            key={`${it.field}:${it.value}`}
            item={it}
            orgId={orgId}
            options={options}
            busy={busy}
            onReplace={onReplace}
          />
        ))}
      </ul>
    </section>
  );
}

function UnknownItem({
  item,
  orgId,
  options,
  busy,
  onReplace,
}: {
  item: UnknownValue;
  orgId: string;
  options: FixOptions;
  busy: boolean;
  onReplace: (r: Replace) => void;
}) {
  const t = useTranslations('imports');
  const id = useId();
  const [to, setTo] = useState('');
  const [label, setLabel] = useState('');
  const list =
    item.field === 'branch'
      ? options.branches.map((b) => ({ code: b.code, label: `${b.code} · ${b.name}` }))
      : item.field === 'unit'
        ? options.units.map((u) => ({ code: u.code, label: `${u.code} · ${u.name}` }))
        : null;

  return (
    <li className="flex flex-col gap-2 py-3 first:pt-0 last:pb-0 lg:flex-row lg:items-center lg:gap-4">
      <div className="flex min-w-0 flex-col lg:w-64">
        <span className="truncate text-sm">
          {t(`fields.${item.field}`)}: <span className="font-medium">«{item.value}»</span>
        </span>
        <span className="num text-sm text-muted">{t('fix.rowsAffected', { n: formatNumber(item.count) })}</span>
      </div>
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <label htmlFor={id} className="sr-only">
          {t('fix.replaceWith', { value: item.value })}
        </label>
        {list ? (
          <Select id={id} value={to} disabled={busy} onChange={(e) => setTo(e.target.value)}>
            <option value="">{t('fix.choose')}</option>
            {list.map((x) => (
              <option key={x.code} value={x.code}>
                {x.label}
              </option>
            ))}
          </Select>
        ) : (
          <>
            <VariantPicker
              orgId={orgId}
              branchId=""
              withPrice={false}
              disabled={busy}
              onPick={(v) => {
                setTo(v.sku);
                setLabel(v.label);
              }}
            />
            {label ? <span className="text-sm text-muted">{t('fix.picked', { label })}</span> : null}
          </>
        )}
      </div>
      <Button
        variant="secondary"
        disabled={busy || !to}
        onClick={() => onReplace({ field: item.field, from: item.value, to })}
      >
        {busy ? <LoaderCircle aria-hidden size={16} className="animate-spin motion-reduce:animate-none" /> : null}
        {t('fix.applyAll', { n: formatNumber(item.count) })}
      </Button>
    </li>
  );
}
