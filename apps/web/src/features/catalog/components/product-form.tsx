'use client';
import { formatMoney, fromDecimalString, parseMoney, toDecimalString } from '@retail/shared/money';
import { VAT_TYPES } from '@retail/shared/schemas/catalog';
import { CircleAlert, CircleCheck, Layers, Plus, X } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useActionState, useMemo, useRef, useState } from 'react';
import { describedBy, FormField } from '@/components/patterns/form-field';
import { Button, buttonClass } from '@/components/ui/button';
import { Input, Select, Textarea } from '@/components/ui/input';
import { cn } from '@/lib/cn';
import { flattenTree } from '../lib/tree';
import { type FormState, saveProductAction } from '../server/actions';
import type { Brand, Category, ProductDetail, Unit } from '../server/queries';

type VariantRow = { key: string; id?: string; name: string; sku: string; barcodes: string; price: string };
type PackRow = { key: string; unitId: string; factor: string };

/** «12500.00» → «12500», «12500.50» → «12500.50»: маягтад цэвэр харагдуулна. */
const priceInput = (v: string | null) => (v === null ? '' : toDecimalString(fromDecimalString(v)).replace(/\.00$/, ''));
const showPrice = (v: string) => {
  const m = parseMoney(v);
  return m === null ? v : formatMoney(m);
};

/**
 * Бараа нэмэх, засах. Ихэнх бараа нэг хувилбартай тул энгийн горимоор эхэлнэ;
 * «Хувилбар нэмэх»-ээр өнгө, размер зэрэг мөрүүд гарна. Үнийн эрхгүй хүнд үнэ зөвхөн харагдана.
 */
export function ProductForm({
  orgId,
  slug,
  product,
  categories,
  brands,
  units,
  canPrice,
  readOnly = false,
}: {
  orgId: string;
  slug: string;
  product?: ProductDetail | undefined;
  categories: Category[];
  brands: Brand[];
  units: Unit[];
  canPrice: boolean;
  readOnly?: boolean;
}) {
  const t = useTranslations();
  const [state, action, pending] = useActionState<FormState, FormData>(saveProductAction, null);
  const fe = state && !state.ok ? state.fieldErrors : undefined;
  const err = (f: string) => {
    const k = fe?.[f]?.[0];
    return k ? t(k) : undefined;
  };
  const v = state && !state.ok ? state.values : undefined;
  const val = (k: string, initial: string | null | undefined) => v?.[k] ?? initial ?? '';
  const formErr = state && !state.ok && !fe ? state.code : undefined;
  const hasFieldErrors = !!fe && Object.keys(fe).length > 0;

  const counter = useRef(0);
  const key = () => `new-${++counter.current}`;
  const [variants, setVariants] = useState<VariantRow[]>(() =>
    product?.variants.length
      ? product.variants.map((x) => ({
          key: x.id,
          id: x.id,
          name: x.name ?? '',
          sku: x.sku,
          barcodes: x.barcodes.join(', '),
          price: priceInput(x.price),
        }))
      : [{ key: 'v0', name: '', sku: '', barcodes: '', price: '' }],
  );
  const [packs, setPacks] = useState<PackRow[]>(() =>
    (product?.packs ?? []).map((p) => ({ key: p.unit_id, unitId: p.unit_id, factor: String(p.factor) })),
  );
  const [multi, setMulti] = useState(variants.length > 1);
  const [kind, setKind] = useState(val('kind', product?.kind ?? 'goods'));
  const [baseUnit, setBaseUnit] = useState(val('baseUnitId', product?.base_unit_id ?? units[0]?.id));

  const tree = useMemo(
    () =>
      flattenTree(categories.filter((c) => !c.archived_at || c.id === product?.category_id)).map((c) => ({
        id: c.id,
        label: `${' '.repeat(c.depth)}${c.name}`,
      })),
    [categories, product?.category_id],
  );
  const activeBrands = brands.filter((b) => !b.archived_at || b.id === product?.brand_id);
  const optional = t('onboarding.optional');
  const removed = product ? product.variants.filter((x) => !variants.some((r) => r.id === x.id)).length : 0;

  const setVariant = (i: number, patch: Partial<VariantRow>) =>
    setVariants((rows) => rows.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  const setPack = (i: number, patch: Partial<PackRow>) =>
    setPacks((rows) => rows.map((r, j) => (j === i ? { ...r, ...patch } : r)));

  const payloadVariants = JSON.stringify(
    variants.map(({ id, name, sku, barcodes, price }) => ({ id, name, sku, barcodes, ...(canPrice ? { price } : {}) })),
  );
  const payloadPacks = JSON.stringify(kind === 'goods' ? packs.map(({ unitId, factor }) => ({ unitId, factor })) : []);

  const cellErr = (i: number, f: string) => err(`variants.${i}.${f}`);
  const priceCell = (row: VariantRow, i: number, id: string) =>
    canPrice ? (
      <Input
        id={id}
        value={row.price}
        onChange={(e) => setVariant(i, { price: e.target.value })}
        inputMode="decimal"
        autoComplete="off"
        placeholder="0"
        className="num text-right"
        aria-invalid={!!cellErr(i, 'price')}
        aria-describedby={describedBy(id, cellErr(i, 'price'))}
      />
    ) : (
      <p id={id} className="num flex h-11 items-center justify-end text-base text-muted">
        {row.price ? showPrice(row.price) : t('catalog.noPrice')}
      </p>
    );

  return (
    <form key={state?.ok ? state.at : 'product'} action={action} className="flex flex-col gap-8" noValidate>
      <input type="hidden" name="orgId" value={orgId} />
      <input type="hidden" name="slug" value={slug} />
      <input type="hidden" name="canPrice" value={canPrice ? '1' : '0'} />
      {product ? <input type="hidden" name="productId" value={product.id} /> : null}
      <input type="hidden" name="variants" value={payloadVariants} />
      <input type="hidden" name="packs" value={payloadPacks} />

      <fieldset disabled={readOnly || pending} className="flex flex-col gap-8">
        {/* Үндсэн мэдээлэл */}
        <section className="flex flex-col gap-5">
          <FormField id="name" label={t('catalog.name')} error={err('name')}>
            <Input
              id="name"
              name="name"
              defaultValue={val('name', product?.name)}
              placeholder={t('catalog.namePlaceholder')}
              maxLength={200}
              required
              aria-invalid={!!err('name')}
              aria-describedby={describedBy('name', err('name'))}
            />
          </FormField>
          <div className="grid gap-5 sm:grid-cols-2">
            <FormField id="categoryId" label={t('catalog.category')} optionalLabel={optional} error={err('categoryId')}>
              <Select id="categoryId" name="categoryId" defaultValue={val('categoryId', product?.category_id)}>
                <option value="">{t('catalog.noCategory')}</option>
                {tree.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.label}
                  </option>
                ))}
              </Select>
            </FormField>
            <FormField id="brandId" label={t('catalog.brand')} optionalLabel={optional} error={err('brandId')}>
              <Select id="brandId" name="brandId" defaultValue={val('brandId', product?.brand_id)}>
                <option value="">{t('catalog.noBrand')}</option>
                {activeBrands.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </Select>
            </FormField>
            <FormField id="kind" label={t('catalog.kind')}>
              <Select id="kind" name="kind" value={kind} onChange={(e) => setKind(e.target.value)}>
                <option value="goods">{t('catalog.kinds.goods')}</option>
                <option value="service">{t('catalog.kinds.service')}</option>
              </Select>
            </FormField>
            <FormField id="baseUnitId" label={t('catalog.baseUnit')} error={err('baseUnitId')}>
              <Select
                id="baseUnitId"
                name="baseUnitId"
                value={baseUnit}
                onChange={(e) => setBaseUnit(e.target.value)}
                aria-invalid={!!err('baseUnitId')}
              >
                {units.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.name} ({u.code})
                  </option>
                ))}
              </Select>
            </FormField>
          </div>
        </section>

        {/* Код ба үнэ */}
        <section className="flex flex-col gap-4">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div className="flex flex-col gap-1">
              <h2 className="text-base font-semibold">{t('catalog.codesTitle')}</h2>
              <p className="text-sm text-muted">{multi ? t('catalog.variantsLead') : t('catalog.codesLead')}</p>
            </div>
            {!multi && !readOnly ? (
              <button type="button" className={buttonClass('ghost', 'sm')} onClick={() => setMulti(true)}>
                <Layers aria-hidden size={14} />
                {t('catalog.addVariants')}
              </button>
            ) : null}
          </div>

          {!multi ? (
            (() => {
              const row = variants[0] as VariantRow;
              return (
                <div className="grid gap-5 sm:grid-cols-[1fr_1.4fr_1fr]">
                  <FormField id="v0-sku" label={t('catalog.sku')} hint={t('catalog.skuHint')} error={cellErr(0, 'sku')}>
                    <Input
                      id="v0-sku"
                      value={row.sku}
                      onChange={(e) => setVariant(0, { sku: e.target.value.toUpperCase() })}
                      autoComplete="off"
                      spellCheck={false}
                      maxLength={40}
                      className="num uppercase"
                      aria-invalid={!!cellErr(0, 'sku')}
                      aria-describedby={describedBy('v0-sku', cellErr(0, 'sku'))}
                    />
                  </FormField>
                  <FormField
                    id="v0-barcodes"
                    label={t('catalog.barcodes')}
                    optionalLabel={optional}
                    hint={t('catalog.barcodesHint')}
                    error={cellErr(0, 'barcodes')}
                  >
                    <Input
                      id="v0-barcodes"
                      value={row.barcodes}
                      onChange={(e) => setVariant(0, { barcodes: e.target.value })}
                      inputMode="numeric"
                      autoComplete="off"
                      spellCheck={false}
                      className="num"
                      aria-invalid={!!cellErr(0, 'barcodes')}
                      aria-describedby={describedBy('v0-barcodes', cellErr(0, 'barcodes'))}
                    />
                  </FormField>
                  <FormField
                    id="v0-price"
                    label={t('catalog.price')}
                    optionalLabel={canPrice ? optional : undefined}
                    hint={canPrice ? undefined : t('catalog.priceNoRight')}
                    error={cellErr(0, 'price')}
                  >
                    {priceCell(row, 0, 'v0-price')}
                  </FormField>
                </div>
              );
            })()
          ) : (
            <div className="overflow-x-auto rounded-md border border-border">
              <table className="w-full min-w-xl text-left text-sm">
                <thead className="border-b border-border bg-surface-sunken text-muted">
                  <tr>
                    <th className="px-3 py-2 font-medium">{t('catalog.variantName')}</th>
                    <th className="w-36 px-3 py-2 font-medium">{t('catalog.sku')}</th>
                    <th className="px-3 py-2 font-medium">{t('catalog.barcodes')}</th>
                    <th className="w-32 px-3 py-2 text-right font-medium">{t('catalog.price')}</th>
                    <th className="w-10 px-1 py-2">
                      <span className="sr-only">{t('catalog.removeVariant')}</span>
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {variants.map((row, i) => {
                    const errs = ['name', 'sku', 'barcodes', 'price'].map((f) => cellErr(i, f)).filter(Boolean);
                    return (
                      <tr key={row.key} className="align-top">
                        <td className="px-3 py-2">
                          <Input
                            aria-label={t('catalog.variantName')}
                            value={row.name}
                            onChange={(e) => setVariant(i, { name: e.target.value })}
                            placeholder={t('catalog.variantPlaceholder')}
                            maxLength={80}
                            className="h-9"
                            aria-invalid={!!cellErr(i, 'name')}
                          />
                          {errs.length ? (
                            <p className="mt-1 flex items-center gap-1.5 text-sm text-danger" role="alert">
                              <CircleAlert aria-hidden size={14} />
                              {errs[0]}
                            </p>
                          ) : null}
                        </td>
                        <td className="px-3 py-2">
                          <Input
                            aria-label={t('catalog.sku')}
                            value={row.sku}
                            onChange={(e) => setVariant(i, { sku: e.target.value.toUpperCase() })}
                            placeholder={t('catalog.skuAuto')}
                            maxLength={40}
                            spellCheck={false}
                            className="num h-9 uppercase"
                            aria-invalid={!!cellErr(i, 'sku')}
                          />
                        </td>
                        <td className="px-3 py-2">
                          <Input
                            aria-label={t('catalog.barcodes')}
                            value={row.barcodes}
                            onChange={(e) => setVariant(i, { barcodes: e.target.value })}
                            inputMode="numeric"
                            spellCheck={false}
                            className="num h-9"
                            aria-invalid={!!cellErr(i, 'barcodes')}
                          />
                        </td>
                        <td className="px-3 py-2">
                          {canPrice ? (
                            <Input
                              aria-label={t('catalog.price')}
                              value={row.price}
                              onChange={(e) => setVariant(i, { price: e.target.value })}
                              inputMode="decimal"
                              placeholder="0"
                              className="num h-9 text-right"
                              aria-invalid={!!cellErr(i, 'price')}
                            />
                          ) : (
                            <p className="num flex h-9 items-center justify-end text-muted">
                              {row.price ? showPrice(row.price) : '—'}
                            </p>
                          )}
                        </td>
                        <td className="px-1 py-2">
                          {variants.length > 1 && !readOnly ? (
                            <button
                              type="button"
                              className={cn(buttonClass('ghost', 'sm'), 'size-9 px-0')}
                              aria-label={t('catalog.removeVariant')}
                              onClick={() => setVariants((rows) => rows.filter((_, j) => j !== i))}
                            >
                              <X aria-hidden size={16} />
                            </button>
                          ) : null}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              {!readOnly ? (
                <div className="flex flex-wrap items-center gap-3 border-t border-border px-3 py-2">
                  <button
                    type="button"
                    className={buttonClass('ghost', 'sm')}
                    disabled={variants.length >= 100}
                    onClick={() =>
                      setVariants((rows) => [
                        ...rows,
                        { key: key(), name: '', sku: '', barcodes: '', price: rows.at(-1)?.price ?? '' },
                      ])
                    }
                  >
                    <Plus aria-hidden size={14} />
                    {t('catalog.addVariant')}
                  </button>
                  {removed > 0 ? (
                    <p className="text-sm text-warning">{t('catalog.removedHint', { count: removed })}</p>
                  ) : null}
                </div>
              ) : null}
            </div>
          )}
          {err('variants') ? (
            <p className="text-sm text-danger" role="alert">
              {err('variants')}
            </p>
          ) : null}
        </section>

        {/* Савлагаа: хайрцаг = 24 ш гэх мэт */}
        {kind === 'goods' ? (
          <section className="flex flex-col gap-3">
            <div className="flex flex-col gap-1">
              <h2 className="text-base font-semibold">{t('catalog.packsTitle')}</h2>
              <p className="text-sm text-muted">{t('catalog.packsLead')}</p>
            </div>
            {packs.map((row, i) => {
              const e = err(`packs.${i}.unitId`) ?? err(`packs.${i}.factor`);
              const base = units.find((u) => u.id === baseUnit);
              return (
                <div key={row.key} className="flex flex-col gap-1">
                  <div className="flex flex-wrap items-center gap-2 text-sm">
                    <span className="text-muted">1</span>
                    <Select
                      aria-label={t('catalog.packUnit')}
                      value={row.unitId}
                      onChange={(ev) => setPack(i, { unitId: ev.target.value })}
                      className="h-9 w-40"
                      aria-invalid={!!err(`packs.${i}.unitId`)}
                    >
                      {units
                        .filter((u) => u.id !== baseUnit)
                        .map((u) => (
                          <option key={u.id} value={u.id}>
                            {u.name}
                          </option>
                        ))}
                    </Select>
                    <span className="text-muted">=</span>
                    <Input
                      aria-label={t('catalog.packFactor')}
                      value={row.factor}
                      onChange={(ev) => setPack(i, { factor: ev.target.value })}
                      inputMode="decimal"
                      className="num h-9 w-24 text-right"
                      aria-invalid={!!err(`packs.${i}.factor`)}
                    />
                    <span className="text-muted">{base?.code}</span>
                    {!readOnly ? (
                      <button
                        type="button"
                        className={cn(buttonClass('ghost', 'sm'), 'size-9 px-0')}
                        aria-label={t('catalog.removePack')}
                        onClick={() => setPacks((rows) => rows.filter((_, j) => j !== i))}
                      >
                        <X aria-hidden size={16} />
                      </button>
                    ) : null}
                  </div>
                  {e ? (
                    <p className="flex items-center gap-1.5 text-sm text-danger" role="alert">
                      <CircleAlert aria-hidden size={14} />
                      {e}
                    </p>
                  ) : null}
                </div>
              );
            })}
            {!readOnly && units.some((u) => u.id !== baseUnit && !packs.some((p) => p.unitId === u.id)) ? (
              <button
                type="button"
                className={cn(buttonClass('ghost', 'sm'), 'w-fit')}
                onClick={() => {
                  const free = units.find((u) => u.id !== baseUnit && !packs.some((p) => p.unitId === u.id));
                  if (free) setPacks((rows) => [...rows, { key: key(), unitId: free.id, factor: '' }]);
                }}
              >
                <Plus aria-hidden size={14} />
                {t('catalog.addPack')}
              </button>
            ) : null}
          </section>
        ) : null}

        {/* Татвар ба бусад */}
        <section className="flex flex-col gap-5">
          <h2 className="text-base font-semibold">{t('catalog.taxTitle')}</h2>
          <div className="grid gap-5 sm:grid-cols-2">
            <FormField id="vatType" label={t('catalog.vat')}>
              <Select id="vatType" name="vatType" defaultValue={val('vatType', product?.vat_type ?? 'standard')}>
                {VAT_TYPES.map((x) => (
                  <option key={x} value={x}>
                    {t(`catalog.vatTypes.${x}`)}
                  </option>
                ))}
              </Select>
            </FormField>
            <FormField
              id="classificationCode"
              label={t('catalog.classification')}
              optionalLabel={optional}
              hint={t('catalog.classificationHint')}
              error={err('classificationCode')}
            >
              <Input
                id="classificationCode"
                name="classificationCode"
                defaultValue={val('classificationCode', product?.classification_code)}
                inputMode="numeric"
                maxLength={12}
                className="num"
                aria-invalid={!!err('classificationCode')}
                aria-describedby={describedBy('classificationCode', err('classificationCode'))}
              />
            </FormField>
          </div>
          <div className="flex flex-col gap-3">
            <label className="flex w-fit items-center gap-2 text-sm">
              <input
                type="checkbox"
                name="cityTaxApplies"
                defaultChecked={v ? v.cityTaxApplies === 'on' : !!product?.city_tax_applies}
                className="size-4 accent-primary"
              />
              {t('catalog.cityTax')}
            </label>
            {kind === 'goods' ? (
              <label className="flex w-fit items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  name="trackStock"
                  defaultChecked={v ? v.trackStock === 'on' : (product?.track_stock ?? true)}
                  className="size-4 accent-primary"
                />
                {t('catalog.trackStock')}
              </label>
            ) : null}
          </div>
          <FormField
            id="description"
            label={t('catalog.description')}
            optionalLabel={optional}
            error={err('description')}
          >
            <Textarea
              id="description"
              name="description"
              defaultValue={val('description', product?.description)}
              maxLength={1000}
              rows={3}
            />
          </FormField>
        </section>
      </fieldset>

      {!readOnly ? (
        <div className="flex flex-wrap items-center gap-3 border-t border-border pt-5">
          <Button type="submit" disabled={pending}>
            {product ? t('catalog.save') : t('catalog.create')}
          </Button>
          {formErr ? (
            <p className="text-sm text-danger" role="alert">
              {t(formErr)}
            </p>
          ) : hasFieldErrors ? (
            <p className="text-sm text-danger" role="alert">
              {t('catalog.fixErrors')}
            </p>
          ) : null}
          {state?.ok ? (
            <p className="flex items-center gap-1.5 text-sm text-success" aria-live="polite">
              <CircleCheck aria-hidden size={14} />
              {t('catalog.saved')}
            </p>
          ) : null}
        </div>
      ) : null}
    </form>
  );
}
