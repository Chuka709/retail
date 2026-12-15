import { PAGE_SIZE } from '../lib/list-params';
import 'server-only';
import { cache } from 'react';
import { createClient } from '@/lib/supabase/server';

/**
 * 1.4 Каталог — унших. Бүх жагсаалт хязгаартай (limit), тоолохгүй (count хийхгүй) — free plan-д ачаалал бага.
 * Мөнгө numeric мөрөөр («12500.00») ирнэ; харуулахдаа fromDecimalString + formatMoney.
 */
export type Category = {
  id: string;
  parent_id: string | null;
  name: string;
  sort_order: number;
  archived_at: string | null;
};
export type Brand = { id: string; name: string; archived_at: string | null };
export type Unit = { id: string; code: string; name: string; allows_fraction: boolean };

export type ProductListItem = {
  id: string;
  name: string;
  kind: 'goods' | 'service' | 'bundle';
  category_id: string | null;
  brand_id: string | null;
  archived_at: string | null;
  variant_count: number;
  sku: string | null;
  barcode: string | null;
  price_min: string | number | null;
  price_max: string | number | null;
};

export type SearchParams = {
  q?: string | undefined;
  categoryId?: string | undefined;
  brandId?: string | undefined;
  archived?: boolean;
  page?: number;
};

export const searchProducts = cache(
  async (orgId: string, s: SearchParams): Promise<{ items: ProductListItem[]; hasMore: boolean }> => {
    const supabase = await createClient();
    const page = Math.max(1, s.page ?? 1);
    const { data, error } = await supabase.rpc('search_products', {
      p_org: orgId,
      p: {
        q: s.q ?? '',
        category_id: s.categoryId ?? null,
        brand_id: s.brandId ?? null,
        archived: !!s.archived,
        limit: PAGE_SIZE,
        offset: (page - 1) * PAGE_SIZE,
      },
    });
    if (error || !data) return { items: [], hasMore: false };
    const r = data as { items: ProductListItem[]; has_more: boolean };
    return { items: r.items, hasMore: r.has_more };
  },
);

export const listCategories = cache(async (orgId: string): Promise<Category[]> => {
  const supabase = await createClient();
  const { data } = await supabase
    .from('categories')
    .select('id, parent_id, name, sort_order, archived_at')
    .eq('organization_id', orgId)
    .order('sort_order')
    .order('name')
    .limit(1000);
  return (data ?? []) as Category[];
});

export const listBrands = cache(async (orgId: string): Promise<Brand[]> => {
  const supabase = await createClient();
  const { data } = await supabase
    .from('brands')
    .select('id, name, archived_at')
    .eq('organization_id', orgId)
    .order('name')
    .limit(1000);
  return (data ?? []) as Brand[];
});

export const listUnits = cache(async (orgId: string): Promise<Unit[]> => {
  const supabase = await createClient();
  const { data } = await supabase
    .from('units')
    .select('id, code, name, allows_fraction')
    .eq('organization_id', orgId)
    .order('code')
    .limit(200);
  return (data ?? []) as Unit[];
});

export type VariantDetail = {
  id: string;
  sku: string;
  name: string | null;
  is_default: boolean;
  barcodes: string[];
  /** Байгууллагын үндсэн одоогийн үнэ; тавиагүй бол null. */
  price: string | null;
  /** Салбарын тусгай одоогийн үнэ: branch_id → үнэ. */
  branch_prices: Record<string, string>;
};

export type ProductDetail = {
  id: string;
  name: string;
  kind: 'goods' | 'service' | 'bundle';
  category_id: string | null;
  brand_id: string | null;
  base_unit_id: string;
  vat_type: 'standard' | 'zero' | 'exempt';
  city_tax_applies: boolean;
  classification_code: string | null;
  description: string | null;
  track_stock: boolean;
  archived_at: string | null;
  variants: VariantDetail[];
  packs: { unit_id: string; factor: number }[];
};

type RawVariant = {
  id: string;
  sku: string;
  name: string | null;
  is_default: boolean;
  created_at: string;
  barcodes: { barcode: string; created_at: string }[];
};

const dec = (v: string | number) => (typeof v === 'number' ? v.toFixed(2) : v);

/**
 * Бараа + идэвхтэй хувилбар, бар код, савлагаа (нэг асуулга) ба одоогийн үнэ (open_prices view) — зэрэг 2 асуулга.
 */
export const getProduct = cache(async (orgId: string, id: string): Promise<ProductDetail | null> => {
  const supabase = await createClient();
  const [{ data }, { data: prices }] = await Promise.all([
    supabase
      .from('products')
      .select(
        `id, name, kind, category_id, brand_id, base_unit_id, vat_type, city_tax_applies, classification_code,
         description, track_stock, archived_at,
         product_units(unit_id, factor),
         product_variants(id, sku, name, is_default, created_at, barcodes(barcode, created_at))`,
      )
      .eq('organization_id', orgId)
      .eq('id', id)
      .is('product_variants.archived_at', null)
      .maybeSingle(),
    supabase
      .from('open_prices')
      .select('variant_id, branch_id, price')
      .eq('organization_id', orgId)
      .eq('product_id', id)
      .limit(5000),
  ]);
  if (!data) return null;
  const raw = data as unknown as Omit<ProductDetail, 'variants' | 'packs'> & {
    product_units: { unit_id: string; factor: string | number }[];
    product_variants: RawVariant[];
  };
  const open = (prices ?? []) as { variant_id: string; branch_id: string | null; price: string | number }[];
  const variants = [...raw.product_variants]
    .sort((a, b) => Number(b.is_default) - Number(a.is_default) || a.created_at.localeCompare(b.created_at))
    .map((v): VariantDetail => {
      const mine = open.filter((p) => p.variant_id === v.id);
      const base = mine.find((p) => p.branch_id === null);
      return {
        id: v.id,
        sku: v.sku,
        name: v.name,
        is_default: v.is_default,
        barcodes: [...v.barcodes].sort((a, b) => a.created_at.localeCompare(b.created_at)).map((b) => b.barcode),
        price: base ? dec(base.price) : null,
        branch_prices: Object.fromEntries(
          mine.filter((p) => p.branch_id).map((p) => [p.branch_id as string, dec(p.price)]),
        ),
      };
    });
  const { product_units, product_variants: _variants, ...rest } = raw;
  return {
    ...rest,
    variants,
    packs: product_units.map((u) => ({ unit_id: u.unit_id, factor: Number(u.factor) })),
  };
});

export type PriceHistoryRow = {
  id: string;
  variant_id: string;
  branch_id: string | null;
  price: string;
  valid: string;
  created_at: string;
};

/** Үнийн түүх: барааны бүх хувилбарын сүүлийн 30 өөрчлөлт. */
export const getPriceHistory = cache(async (orgId: string, variantIds: string[]): Promise<PriceHistoryRow[]> => {
  if (variantIds.length === 0) return [];
  const supabase = await createClient();
  const { data } = await supabase
    .from('variant_prices')
    .select('id, variant_id, branch_id, price, valid, created_at')
    .eq('organization_id', orgId)
    .in('variant_id', variantIds)
    .order('created_at', { ascending: false })
    .limit(30);
  return ((data ?? []) as (Omit<PriceHistoryRow, 'price'> & { price: string | number })[]).map((r) => ({
    ...r,
    price: dec(r.price),
  }));
});
