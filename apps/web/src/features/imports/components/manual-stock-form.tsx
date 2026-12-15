'use client';
import { formatNumber } from '@retail/shared/number';
import { CircleAlert, CircleCheck, LoaderCircle, Trash2 } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { FormField } from '@/components/patterns/form-field';
import { type PickedVariant, VariantPicker } from '@/components/patterns/variant-picker';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input, Select } from '@/components/ui/input';
import { errorKey } from '@/lib/errors';
import { createClient } from '@/lib/supabase/browser';
import { groupDecimal } from '../lib/format';

type Line = PickedVariant & { key: string; current: string | null; counted: string };
const QTY = /^\d{1,9}(\.\d{1,3})?$/;

/**
 * Үлдэгдэл гараар: тоолсон тоог оруулна, систем зөрүүг тооцож засварын хөдөлгөөн бичнэ (adjust_stock).
 * Нэг удаад 200 хүртэл мөр. Бүтэн тооллого (тооллогын баримт, хоёр шат) 1.6-д.
 */
export function ManualStockForm({
  orgId,
  branches,
}: {
  orgId: string;
  branches: { id: string; code: string; name: string }[];
}) {
  const t = useTranslations('imports.manual');
  const te = useTranslations('errors');
  const [branchId, setBranchId] = useState(branches[0]?.id ?? '');
  const [note, setNote] = useState('');
  const [lines, setLines] = useState<Line[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  async function add(v: PickedVariant) {
    setDone(null);
    if (lines.some((l) => l.variantId === v.variantId)) return;
    const key = crypto.randomUUID();
    setLines((ls) => [...ls, { ...v, key, current: null, counted: '' }]);
    const { data } = await createClient()
      .from('stock_balances')
      .select('qty')
      .eq('branch_id', branchId)
      .eq('variant_id', v.variantId)
      .maybeSingle();
    const q = data?.qty;
    const current = q == null ? '0' : typeof q === 'number' ? String(q) : String(q);
    setLines((ls) => ls.map((l) => (l.key === key ? { ...l, current } : l)));
  }

  const valid = (l: Line) => QTY.test(l.counted.trim());

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setDone(null);
    if (!lines.length) return setError(t('noLines'));
    if (lines.some((l) => !valid(l))) return setError(t('fixCounts'));
    setBusy(true);
    const { data, error: err } = await createClient().rpc('adjust_stock', {
      p_org: orgId,
      p: {
        branch_id: branchId,
        note: note.trim() || null,
        lines: lines.map((l) => ({ variant_id: l.variantId, qty: l.counted.trim() })),
      },
    });
    setBusy(false);
    if (err) return setError(te(errorKey(err)));
    const changed = Number((data as { changed?: number } | null)?.changed ?? 0);
    setDone(changed ? t('stockSaved', { count: changed }) : t('stockSame'));
    setLines([]);
    setNote('');
  }

  if (!branches.length) return <p className="text-sm text-muted">{t('noBranches')}</p>;

  return (
    <form onSubmit={submit} className="flex flex-col gap-4">
      <Card className="grid gap-4 p-5 sm:grid-cols-2">
        <FormField id="stock-branch" label={t('branch')}>
          <Select
            id="stock-branch"
            value={branchId}
            onChange={(e) => {
              setBranchId(e.target.value);
              setLines([]);
            }}
            disabled={busy}
          >
            {branches.map((b) => (
              <option key={b.id} value={b.id}>
                {b.code} · {b.name}
              </option>
            ))}
          </Select>
        </FormField>
        <FormField id="stock-note" label={t('note')} optionalLabel={t('optional')}>
          <Input
            id="stock-note"
            value={note}
            maxLength={200}
            placeholder={t('notePlaceholder')}
            onChange={(e) => setNote(e.target.value)}
            disabled={busy}
          />
        </FormField>
      </Card>

      <Card className="flex flex-col gap-4 p-5">
        <div className="flex flex-col gap-1">
          <h2 className="text-base font-semibold">{t('countTitle')}</h2>
          <p className="text-sm text-muted">{t('countLead')}</p>
        </div>
        <VariantPicker orgId={orgId} branchId={branchId} disabled={busy || lines.length >= 200} onPick={add} />
        {lines.length === 0 ? (
          <p className="rounded-sm bg-surface-sunken px-4 py-6 text-center text-sm text-muted">{t('emptyLines')}</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-border text-muted">
                <tr>
                  <th className="px-2 py-2 font-medium">{t('product')}</th>
                  <th className="w-28 px-2 py-2 text-right font-medium">{t('current')}</th>
                  <th className="w-32 px-2 py-2 text-right font-medium">{t('counted')}</th>
                  <th className="w-28 px-2 py-2 text-right font-medium">{t('diff')}</th>
                  <th className="w-10" />
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {lines.map((l) => (
                  <tr key={l.key}>
                    <td className="px-2 py-2">
                      <span className="block font-medium">{l.label}</span>
                      <span className="num text-xs text-muted">{l.sku}</span>
                    </td>
                    <td className="num px-2 py-2 text-right text-muted">
                      {l.current === null ? '…' : groupDecimal(l.current)}
                    </td>
                    <td className="px-2 py-2">
                      <Input
                        aria-label={t('countedOf', { name: l.label })}
                        inputMode="decimal"
                        className="num h-9 text-right"
                        value={l.counted}
                        aria-invalid={(l.counted !== '' && !valid(l)) || undefined}
                        onChange={(e) =>
                          setLines((ls) =>
                            ls.map((x) => (x.key === l.key ? { ...x, counted: e.target.value.replace(',', '.') } : x)),
                          )
                        }
                        disabled={busy}
                      />
                    </td>
                    <td className="num px-2 py-2 text-right whitespace-nowrap">
                      {l.current !== null && valid(l) ? <Diff from={l.current} to={l.counted.trim()} /> : ''}
                    </td>
                    <td className="px-1 py-2 text-right">
                      <Button
                        variant="ghost"
                        size="sm"
                        aria-label={t('removeLine', { name: l.label })}
                        onClick={() => setLines((ls) => ls.filter((x) => x.key !== l.key))}
                        disabled={busy}
                      >
                        <Trash2 aria-hidden size={16} />
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <div className="flex flex-wrap items-center gap-3">
          <Button type="submit" disabled={busy || lines.length === 0}>
            {busy ? <LoaderCircle aria-hidden size={16} className="animate-spin motion-reduce:animate-none" /> : null}
            {t('saveStock', { count: lines.length })}
          </Button>
          {lines.length >= 200 ? <p className="text-sm text-muted">{t('maxLines')}</p> : null}
        </div>
      </Card>

      {error ? (
        <p className="flex items-center gap-1.5 text-sm text-danger" role="alert">
          <CircleAlert aria-hidden size={14} />
          {error}
        </p>
      ) : null}
      {done ? (
        <p className="flex items-center gap-1.5 text-sm text-success" role="status">
          <CircleCheck aria-hidden size={14} />
          {done}
        </p>
      ) : null}
    </form>
  );
}

/** Зөрүү зөвхөн харуулах зориулалттай: 3 аравтын оронг бүхэл болгож хасна (float алдаагүй). */
function Diff({ from, to }: { from: string; to: string }) {
  const milli = (s: string) => {
    const [w = '0', f = ''] = s.replace('-', '').split('.');
    const v = BigInt(w) * 1000n + BigInt(`${f}000`.slice(0, 3));
    return s.startsWith('-') ? -v : v;
  };
  const d = milli(to) - milli(from);
  if (d === 0n) return <span className="text-muted">0</span>;
  const abs = d < 0n ? -d : d;
  const whole = abs / 1000n;
  const frac = (abs % 1000n).toString().padStart(3, '0').replace(/0+$/, '');
  const txt = `${formatNumber(Number(whole))}${frac ? `.${frac}` : ''}`;
  return <span className={d < 0n ? 'text-danger' : 'text-success'}>{d < 0n ? `−${txt}` : `+${txt}`}</span>;
}
