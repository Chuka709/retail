'use client';
import { formatMoney, fromDecimalString } from '@retail/shared/money';
import { CircleCheck } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useActionState, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input, Select } from '@/components/ui/input';
import { type FormState, setBranchPriceAction } from '../server/actions';
import type { VariantDetail } from '../server/queries';

type Branch = { id: string; code: string; name: string };
const money = (v: string | null | undefined) => (v ? formatMoney(fromDecimalString(v)) : null);
const plain = (v: string | undefined) => (v ? v.replace(/\.00$/, '') : '');

/**
 * Салбарын тусгай үнэ. Хоосон орхивол үндсэн үнэ үйлчилнэ. Мөр бүр тусдаа хадгалагдана
 * (салбар бүрийн эрхийг DB шалгана). Зөвхөн хэрэглэгчийн хамрах хүрээн дэх салбарууд.
 */
export function BranchPrices({
  orgId,
  slug,
  productId,
  variants,
  branches,
}: {
  orgId: string;
  slug: string;
  productId: string;
  variants: VariantDetail[];
  branches: Branch[];
}) {
  const t = useTranslations();
  const [variantId, setVariantId] = useState(variants[0]?.id ?? '');
  const variant = variants.find((x) => x.id === variantId) ?? variants[0];
  if (!variant) return null;

  return (
    <div className="flex flex-col gap-3">
      {variants.length > 1 ? (
        <Select
          aria-label={t('catalog.variantName')}
          value={variant.id}
          onChange={(e) => setVariantId(e.target.value)}
          className="h-9"
        >
          {variants.map((x) => (
            <option key={x.id} value={x.id}>
              {x.name || x.sku}
            </option>
          ))}
        </Select>
      ) : null}
      <p className="text-sm text-muted">
        {variant.price ? t('catalog.basePriceIs', { price: money(variant.price) ?? '' }) : t('catalog.noBasePrice')}
      </p>
      {branches.length === 0 ? (
        <p className="text-sm text-muted">{t('catalog.noBranches')}</p>
      ) : (
        <ul className="flex flex-col divide-y divide-border">
          {branches.map((b) => (
            <BranchPriceRow
              key={`${variant.id}-${b.id}`}
              orgId={orgId}
              slug={slug}
              productId={productId}
              variantId={variant.id}
              branch={b}
              current={variant.branch_prices[b.id]}
              disabled={!variant.price}
            />
          ))}
        </ul>
      )}
    </div>
  );
}

function BranchPriceRow({
  orgId,
  slug,
  productId,
  variantId,
  branch,
  current,
  disabled,
}: {
  orgId: string;
  slug: string;
  productId: string;
  variantId: string;
  branch: Branch;
  current: string | undefined;
  disabled: boolean;
}) {
  const t = useTranslations();
  const [state, action, pending] = useActionState<FormState, FormData>(setBranchPriceAction, null);
  const err = state && !state.ok ? (state.fieldErrors?.price?.[0] ?? state.code) : undefined;
  const id = `bp-${branch.id}`;
  return (
    <li className="flex flex-col gap-1 py-2">
      <form action={action} className="flex items-center gap-2">
        <input type="hidden" name="orgId" value={orgId} />
        <input type="hidden" name="slug" value={slug} />
        <input type="hidden" name="productId" value={productId} />
        <input type="hidden" name="variantId" value={variantId} />
        <input type="hidden" name="branchId" value={branch.id} />
        <label htmlFor={id} className="min-w-0 flex-1 text-sm">
          <span className="num mr-1.5 text-muted">{branch.code}</span>
          <span className="font-medium">{branch.name}</span>
        </label>
        <Input
          id={id}
          name="price"
          defaultValue={state && !state.ok ? state.values?.price : plain(current)}
          placeholder={t('catalog.useBase')}
          inputMode="decimal"
          autoComplete="off"
          disabled={disabled || pending}
          className="num h-9 w-28 text-right"
          aria-invalid={!!err}
          aria-describedby={err ? `${id}-error` : undefined}
        />
        <Button type="submit" size="sm" variant="secondary" disabled={disabled || pending}>
          {t('catalog.setPrice')}
        </Button>
      </form>
      {err ? (
        <p id={`${id}-error`} className="text-right text-sm text-danger" role="alert">
          {t(err)}
        </p>
      ) : state?.ok ? (
        <p className="flex items-center justify-end gap-1.5 text-sm text-success" aria-live="polite">
          <CircleCheck aria-hidden size={14} />
          {t('catalog.saved')}
        </p>
      ) : null}
    </li>
  );
}
