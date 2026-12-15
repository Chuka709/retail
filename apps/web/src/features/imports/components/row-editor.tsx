'use client';
import { IMPORT_FIELDS, type ImportEntity, type ImportField, type RowError } from '@retail/shared/import';
import { LoaderCircle } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useId, useState } from 'react';
import { describedBy, FormField } from '@/components/patterns/form-field';
import { VariantPicker } from '@/components/patterns/variant-picker';
import { Button } from '@/components/ui/button';
import { Input, Select } from '@/components/ui/input';
import type { BatchRow } from '../lib/client';
import { type EditValues, initialValues, normalizeEdited } from '../lib/fix';
import type { FixOptions } from '../server/queries';

const VAT = ['standard', 'zero', 'exempt'] as const;
const PAYMENT = ['cash', 'card', 'qpay', 'socialpay', 'bank_transfer', 'other'] as const;
const DECIMAL: ReadonlySet<ImportField> = new Set(['price', 'qty', 'discount']);

/** Сонголттой талбарын анхны утгыг жагсаалтын кодтой тааруулна (код эсвэл нэрээр). */
function matchCode(list: { code: string; name: string }[], v: string | undefined) {
  if (!v) return '';
  const k = v.trim().toLowerCase();
  return list.find((x) => x.code.toLowerCase() === k || x.name.toLowerCase() === k)?.code ?? '';
}

/**
 * Алдаатай нэг мөрийг газар дээр нь засах маягт. Утгыг файлынхтай ижил задлагчаар шалгаад
 * алдаагүй бол onSave-д өгнө (сервер дахин шалгана). Салбар, нэгж, НӨАТ, төлбөрийг жагсаалтаас сонгоно.
 */
export function RowEditor({
  entity,
  row,
  orgId,
  options,
  busy,
  onSave,
  onCancel,
}: {
  entity: ImportEntity;
  row: BatchRow;
  orgId: string;
  options: FixOptions;
  busy: boolean;
  onSave: (v: { raw: EditValues; normalized: EditValues }) => void;
  onCancel: () => void;
}) {
  const t = useTranslations('imports');
  const base = useId();
  const [values, setValues] = useState<EditValues>(() => {
    const v = initialValues(entity, row.raw, row.normalized);
    if (v.branch != null) v.branch = matchCode(options.branches, v.branch) || v.branch;
    if (v.unit != null) v.unit = matchCode(options.units, v.unit) || v.unit;
    return v;
  });
  const [errors, setErrors] = useState<RowError[]>(row.errors ?? []);
  const [picked, setPicked] = useState<string | null>(null);

  const fields = IMPORT_FIELDS[entity];
  const errorOf = (k: ImportField) => {
    const e = errors.filter((x) => x.field === k);
    return e.length ? e.map((x) => t(`err.${x.code}`)).join('; ') : undefined;
  };
  const set = (k: ImportField, v: string) => {
    setValues((s) => ({ ...s, [k]: v }));
    setErrors((s) => s.filter((x) => x.field !== k && !(k === 'barcode' && x.field === 'sku')));
  };

  function save() {
    const r = normalizeEdited(entity, values);
    if (!r.ok) {
      setErrors(r.errors);
      return;
    }
    onSave({ raw: r.raw, normalized: r.normalized });
  }

  const control = (k: ImportField, id: string, err: string | undefined) => {
    const common = {
      id,
      'aria-invalid': err ? true : undefined,
      'aria-describedby': describedBy(id, err),
      disabled: busy,
    } as const;
    const select = (list: readonly { code: string; label: string }[], current: string | undefined) => {
      const has = !current || list.some((x) => x.code === current);
      return (
        <Select {...common} value={has ? (current ?? '') : ''} onChange={(e) => set(k, e.target.value)}>
          <option value="">{has ? t('fix.choose') : t('fix.chooseInstead', { value: current ?? '' })}</option>
          {list.map((x) => (
            <option key={x.code} value={x.code}>
              {x.label}
            </option>
          ))}
        </Select>
      );
    };
    if (k === 'branch')
      return select(
        options.branches.map((b) => ({ code: b.code, label: `${b.code} · ${b.name}` })),
        values.branch,
      );
    if (k === 'unit')
      return select(
        options.units.map((u) => ({ code: u.code, label: `${u.code} · ${u.name}` })),
        values.unit,
      );
    if (k === 'vat')
      return select(
        VAT.map((c) => ({ code: c, label: t(`vat.${c}`) })),
        values.vat,
      );
    if (k === 'payment')
      return select(
        PAYMENT.map((c) => ({ code: c, label: t(`manual.payments.${c}`) })),
        values.payment,
      );
    return (
      <Input
        {...common}
        value={values[k] ?? ''}
        inputMode={DECIMAL.has(k) ? 'decimal' : undefined}
        placeholder={k === 'sold_at' ? t('fix.datePlaceholder') : undefined}
        onChange={(e) => set(k, e.target.value)}
      />
    );
  };

  return (
    <div className="flex flex-col gap-4 rounded-sm border border-border-strong bg-surface p-4">
      <div className="flex flex-col gap-0.5">
        <p className="text-sm font-medium">{t('fix.editTitle', { row: row.row_no })}</p>
        <p className="text-sm text-muted">{t('fix.editLead')}</p>
      </div>
      {entity !== 'products' ? (
        <div className="flex flex-col gap-1.5">
          <span className="text-sm font-medium">{t('fix.findProduct')}</span>
          <VariantPicker
            orgId={orgId}
            branchId=""
            withPrice={false}
            goodsOnly={entity === 'stock'}
            disabled={busy}
            onPick={(v) => {
              setValues((s) => ({ ...s, sku: v.sku, barcode: '' }));
              setErrors((s) => s.filter((x) => x.field !== 'sku' && x.field !== 'barcode'));
              setPicked(v.label);
            }}
          />
          {picked ? <p className="text-sm text-muted">{t('fix.picked', { label: picked })}</p> : null}
        </div>
      ) : null}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {fields.map((f) => {
          const id = `${base}-${f.key}`;
          const err = errorOf(f.key);
          return (
            <FormField key={f.key} id={id} label={t(`fields.${f.key}`)} error={err}>
              {control(f.key, id, err)}
            </FormField>
          );
        })}
      </div>
      {errors.some((e) => !fields.some((f) => f.key === e.field)) ? (
        <p className="text-sm text-danger" role="alert">
          {t('fix.fixErrors')}
        </p>
      ) : null}
      <div className="flex flex-wrap gap-2">
        <Button onClick={save} disabled={busy}>
          {busy ? <LoaderCircle aria-hidden size={16} className="animate-spin motion-reduce:animate-none" /> : null}
          {t('fix.save')}
        </Button>
        <Button variant="ghost" onClick={onCancel} disabled={busy}>
          {t('fix.cancel')}
        </Button>
      </div>
    </div>
  );
}
