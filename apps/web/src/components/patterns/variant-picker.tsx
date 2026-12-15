'use client';
import { LoaderCircle, Search } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useEffect, useId, useRef, useState } from 'react';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/cn';
import { createClient } from '@/lib/supabase/browser';

type ProductHit = { id: string; name: string; kind: string; variant_count: number; sku: string | null };

/** Каталогийн search_products (invoker, RLS) — 8 мөр, өртөггүй, хөтчөөс шууд. */
async function searchProducts(orgId: string, q: string, signal: AbortSignal): Promise<ProductHit[]> {
  const { data, error } = await createClient()
    .rpc('search_products', { p_org: orgId, p: { q, archived: false, limit: 8, offset: 0 } })
    .abortSignal(signal);
  if (error || !data) throw error ?? new Error('search_failed');
  return (data as { items: ProductHit[] }).items;
}

export type PickedVariant = {
  variantId: string;
  label: string;
  sku: string;
  /** Тухайн салбарт мөрдөж буй үнэ («12500.00»); үнэгүй бол null. */
  price: string | null;
};

type Variant = { id: string; sku: string; name: string | null; archived_at: string | null };

/**
 * Бараа сонгох: нэр, SKU, бар кодоор бичих явцад хайна (каталогийн хайлттай ижил, хөтчөөс шууд).
 * Нэг хувилбартай бол шууд сонгоно, олон бол хувилбарыг нь гаргана. Үнийг салбарынхаар нь авна
 * (withPrice=false бол үнэ асуухгүй). goodsOnly: үйлчилгээг (үлдэгдэлгүй) жагсаалтаас хасна.
 * Гар оруулга (imports) ба үлдэгдэл (stock) хоёр хуваалцана.
 */
export function VariantPicker({
  orgId,
  branchId,
  onPick,
  disabled,
  withPrice = true,
  goodsOnly = false,
}: {
  orgId: string;
  branchId: string;
  onPick: (v: PickedVariant) => void;
  disabled?: boolean;
  withPrice?: boolean;
  goodsOnly?: boolean;
}) {
  const t = useTranslations('variantPicker');
  const listId = useId();
  const [q, setQ] = useState('');
  const [items, setItems] = useState<ProductHit[]>([]);
  const [status, setStatus] = useState<'idle' | 'loading' | 'error'>('idle');
  const [open, setOpen] = useState(false);
  const [variants, setVariants] = useState<{ product: ProductHit; list: Variant[] } | null>(null);
  const abort = useRef<AbortController | null>(null);
  const pricesRef = useRef<Map<string, string>>(new Map());

  useEffect(() => {
    const query = q.trim();
    if (query.length < 2) {
      setItems([]);
      setStatus('idle');
      return;
    }
    const timer = setTimeout(async () => {
      abort.current?.abort();
      const ctrl = new AbortController();
      abort.current = ctrl;
      setStatus('loading');
      try {
        const r = await searchProducts(orgId, query, ctrl.signal);
        if (ctrl.signal.aborted) return;
        setItems(goodsOnly ? r.filter((p) => p.kind === 'goods') : r);
        setStatus('idle');
        setOpen(true);
      } catch {
        if (!ctrl.signal.aborted) setStatus('error');
      }
    }, 300);
    return () => clearTimeout(timer);
  }, [q, orgId, goodsOnly]);

  async function priceFor(productId: string): Promise<Map<string, string>> {
    if (!withPrice) return new Map();
    const { data } = await createClient()
      .from('open_prices')
      .select('variant_id,branch_id,price')
      .eq('product_id', productId)
      .or(`branch_id.is.null,branch_id.eq.${branchId}`);
    const out = new Map<string, string>();
    // Салбарын тусгай үнэ үндсэн үнийг дарна.
    for (const r of (data ?? []) as { variant_id: string; branch_id: string | null; price: string | number }[]) {
      const v = typeof r.price === 'number' ? r.price.toFixed(2) : r.price;
      if (r.branch_id || !out.has(r.variant_id)) out.set(r.variant_id, v);
    }
    return out;
  }

  async function choose(p: ProductHit) {
    setOpen(false);
    setStatus('loading');
    const [{ data }, prices] = await Promise.all([
      createClient()
        .from('product_variants')
        .select('id,sku,name,archived_at')
        .eq('product_id', p.id)
        .is('archived_at', null)
        .order('sku')
        .limit(50),
      priceFor(p.id),
    ]);
    setStatus('idle');
    const list = (data ?? []) as Variant[];
    if (list.length === 1 && list[0]) {
      const v = list[0];
      onPick({ variantId: v.id, label: p.name, sku: v.sku, price: prices.get(v.id) ?? null });
      setQ('');
      setVariants(null);
      return;
    }
    setVariants({ product: p, list });
    pricesRef.current = prices;
  }

  return (
    <div className="relative flex flex-col gap-2">
      <div className="relative">
        <Search
          aria-hidden
          size={16}
          className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-muted"
        />
        <Input
          type="search"
          aria-controls={listId}
          aria-label={t('search')}
          placeholder={t('searchPlaceholder')}
          className="pl-9"
          value={q}
          disabled={disabled}
          onChange={(e) => {
            setQ(e.target.value);
            setVariants(null);
          }}
          onFocus={() => setOpen(true)}
          onKeyDown={(e) => {
            if (e.key === 'Escape') setOpen(false);
            if (e.key === 'Enter') {
              e.preventDefault();
              const first = items[0];
              if (first) void choose(first);
            }
          }}
        />
        {status === 'loading' ? (
          <LoaderCircle
            aria-hidden
            size={16}
            className="absolute top-1/2 right-3 -translate-y-1/2 animate-spin text-muted motion-reduce:animate-none"
          />
        ) : null}
      </div>
      {status === 'error' ? <p className="text-sm text-danger">{t('searchFailed')}</p> : null}

      {open && items.length > 0 && !variants ? (
        <ul
          id={listId}
          className="absolute top-12 z-20 w-full overflow-hidden rounded-md border border-border bg-surface-raised shadow-card"
        >
          {items.map((p) => (
            <li key={p.id}>
              <button
                type="button"
                className="flex w-full items-baseline justify-between gap-3 px-3 py-2.5 text-left text-sm hover:bg-surface-sunken"
                onClick={() => void choose(p)}
              >
                <span className="truncate font-medium">{p.name}</span>
                <span className="num shrink-0 text-muted">
                  {p.variant_count > 1 ? t('variantsN', { count: p.variant_count }) : (p.sku ?? '')}
                </span>
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      {open && q.trim().length >= 2 && status === 'idle' && items.length === 0 && !variants ? (
        <p className="text-sm text-muted">{t('notFound')}</p>
      ) : null}

      {variants ? (
        <div className="flex flex-col gap-2 rounded-sm border border-border p-3">
          <p className="text-sm font-medium">{t('pickVariant', { name: variants.product.name })}</p>
          <div className="flex flex-wrap gap-2">
            {variants.list.map((v) => (
              <button
                key={v.id}
                type="button"
                className={cn(
                  'inline-flex h-8 items-center rounded-full border border-border px-3 text-sm',
                  'hover:border-primary hover:bg-primary-soft hover:text-primary-soft-fg',
                )}
                onClick={() => {
                  onPick({
                    variantId: v.id,
                    label: `${variants.product.name}${v.name ? ` · ${v.name}` : ''}`,
                    sku: v.sku,
                    price: pricesRef.current.get(v.id) ?? null,
                  });
                  setVariants(null);
                  setQ('');
                }}
              >
                {v.name ?? v.sku}
              </button>
            ))}
          </div>
        </div>
      ) : null}
    </div>
  );
}
