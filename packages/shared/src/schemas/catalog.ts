import { z } from 'zod';
import { parseMoney, toDecimalString } from '../money';

/**
 * 1.4 Каталог: бараа, хувилбар, бар код, савлагааны нэгж, үнэ; ангилал, брэнд, нэгж.
 * DB-ийн дүрэмтэй ижил (20261215000200_catalog.sql). Алдааны мессеж нь i18n түлхүүр.
 */
export const PRODUCT_KINDS = ['goods', 'service'] as const;
export const VAT_TYPES = ['standard', 'zero', 'exempt'] as const;
export const MAX_VARIANTS = 100;

const SKU_RE = /^[A-Z0-9][A-Z0-9._\-/]{0,39}$/;
const BARCODE_RE = /^[0-9A-Za-z-]{4,32}$/;

const trimmed = (min: number, max: number) =>
  z.string().trim().min(min, 'errors.too_short').max(max, 'errors.too_long');
const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max, 'errors.too_long')
    .optional()
    .transform((v) => (v ? v : undefined));
const optionalUuid = z
  .union([z.uuid(), z.literal('')])
  .optional()
  .transform((v) => (v ? v : undefined));

/** «4865 0001, 4865002» гэх мэт: хоосон зай, таслал, шинэ мөрөөр салгана; давхардлыг хасна. */
export function splitBarcodes(input: string): string[] {
  return [
    ...new Set(
      input
        .split(/[\s,;]+/)
        .map((s) => s.trim())
        .filter(Boolean),
    ),
  ];
}

/** Үнийн талбар: хоосон = тавихгүй, үгүй бол «12500» / «12,500.50» → «12500.50» (RPC руу). */
const priceField = z
  .string()
  .trim()
  .optional()
  .transform((v, ctx) => {
    if (!v) return undefined;
    const m = parseMoney(v);
    if (m === null || m < 0 || m > 99_999_999_999_999) {
      ctx.addIssue({ code: 'custom', message: 'errors.catalog.bad_price' });
      return z.NEVER;
    }
    return toDecimalString(m);
  });

export const variantSchema = z.object({
  id: optionalUuid,
  name: optionalText(80),
  sku: z
    .string()
    .trim()
    .toUpperCase()
    .refine((v) => v === '' || SKU_RE.test(v), 'errors.catalog.bad_sku'),
  barcodes: z
    .string()
    .default('')
    .transform((v) => splitBarcodes(v))
    .refine((list) => list.every((b) => BARCODE_RE.test(b)), 'errors.catalog.bad_barcode')
    .refine((list) => list.length <= 10, 'errors.catalog.too_many_barcodes'),
  price: priceField,
});
export type VariantInput = z.input<typeof variantSchema>;

export const packSchema = z.object({
  unitId: z.uuid('errors.required'),
  factor: z.coerce
    .number('errors.catalog.bad_factor')
    .positive('errors.catalog.bad_factor')
    .max(100_000, 'errors.catalog.bad_factor')
    .transform((v) => Math.round(v * 10_000) / 10_000),
});

export const productSchema = z
  .object({
    id: optionalUuid,
    name: trimmed(1, 200),
    kind: z.enum(PRODUCT_KINDS).default('goods'),
    categoryId: optionalUuid,
    brandId: optionalUuid,
    baseUnitId: z.uuid('errors.required'),
    vatType: z.enum(VAT_TYPES).default('standard'),
    cityTaxApplies: z.boolean().default(false),
    trackStock: z.boolean().default(true),
    classificationCode: z
      .string()
      .trim()
      .regex(/^(\d{4,12})?$/, 'errors.catalog.bad_classification')
      .optional()
      .transform((v) => (v ? v : undefined)),
    description: optionalText(1000),
    variants: z.array(variantSchema).min(1, 'errors.catalog.bad_variants').max(MAX_VARIANTS),
    packs: z.array(packSchema).max(10).default([]),
  })
  .superRefine((p, ctx) => {
    const skus = new Map<string, number>();
    const codes = new Map<string, number>();
    p.variants.forEach((v, i) => {
      if (v.sku) {
        if (skus.has(v.sku))
          ctx.addIssue({ code: 'custom', path: ['variants', i, 'sku'], message: 'errors.catalog.sku_taken' });
        skus.set(v.sku, i);
      }
      for (const b of v.barcodes) {
        if (codes.has(b))
          ctx.addIssue({ code: 'custom', path: ['variants', i, 'barcodes'], message: 'errors.catalog.barcode_taken' });
        codes.set(b, i);
      }
    });
    const units = new Set<string>();
    p.packs.forEach((u, i) => {
      if (u.unitId === p.baseUnitId || units.has(u.unitId))
        ctx.addIssue({ code: 'custom', path: ['packs', i, 'unitId'], message: 'errors.catalog.bad_pack' });
      units.add(u.unitId);
    });
  });
export type ProductInput = z.input<typeof productSchema>;
export type Product = z.output<typeof productSchema>;

/**
 * upsert_product RPC-ийн ачаалал. withPrices=false (price.update эрхгүй) бол үнийг огт илгээхгүй —
 * DB одоогийн үнийг хэвээр үлдээнэ.
 */
export function toUpsertPayload(p: Product, withPrices: boolean) {
  return {
    id: p.id,
    name: p.name,
    kind: p.kind,
    category_id: p.categoryId ?? null,
    brand_id: p.brandId ?? null,
    base_unit_id: p.baseUnitId,
    vat_type: p.vatType,
    city_tax_applies: p.cityTaxApplies,
    track_stock: p.kind === 'goods' && p.trackStock,
    classification_code: p.classificationCode ?? null,
    description: p.description ?? null,
    variants: p.variants.map((v) => ({
      id: v.id,
      sku: v.sku,
      name: v.name ?? null,
      barcodes: v.barcodes,
      ...(withPrices && v.price !== undefined ? { price: v.price } : {}),
    })),
    units: p.packs.map((u) => ({ unit_id: u.unitId, factor: u.factor })),
  };
}

/** zod-ын алдааг «variants.0.sku» гэх мэт замаар. */
export function issuesByPath(error: z.ZodError): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  for (const i of error.issues) {
    const key = i.path.join('.') || '_';
    const list = out[key] ?? [];
    list.push(i.message);
    out[key] = list;
  }
  return out;
}

export const categorySchema = z.object({
  name: trimmed(1, 60),
  parentId: optionalUuid,
});

export const brandSchema = z.object({ name: trimmed(1, 60) });

export const unitSchema = z.object({
  code: z.string().trim().min(1, 'errors.too_short').max(12, 'errors.too_long'),
  name: trimmed(1, 40),
  allowsFraction: z.boolean().default(false),
});

export const branchPriceSchema = z.object({
  variantId: z.uuid(),
  branchId: z.uuid(),
  price: priceField,
});
