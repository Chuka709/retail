'use client';
import { add, formatMoney, type Minor, multiply, parseMoney, toDecimalString, ZERO } from '@retail/shared/money';
import { CircleAlert, CloudOff, LoaderCircle, Minus, Plus, ScanBarcode, Trash2 } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useRef, useState } from 'react';
import { type PickedVariant, VariantPicker } from '@/components/patterns/variant-picker';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { MoneyInput } from '@/components/ui/money-input';
import { errorKey } from '@/lib/errors';
import { createClient } from '@/lib/supabase/browser';
import { minor, PAYMENTS, type PaymentMethod, type ReceiptData } from '../lib/money';
import {
  type Catalog,
  type CatalogItem,
  enqueueSale,
  findInCatalog,
  isNetworkError,
  loadCatalog,
  offlineReceipt,
  offlineReceiptNo,
  type QueuedSale,
  searchCatalog,
} from '../lib/offline';
import { CameraScanner } from './camera-scanner';
import { useOnline } from './use-online';

type Line = {
  key: string;
  variantId: string;
  unitId: string | null;
  label: string;
  sku: string;
  qty: number;
  price: Minor;
  discount: string;
};

const lineGross = (l: Line) => multiply(l.price, l.qty);
const lineDisc = (l: Line): Minor | null => (l.discount.trim() === '' ? ZERO : parseMoney(l.discount));

/**
 * Касс: бар код уншуулах (USB уншигч Enter дардаг), нэр/SKU-гаар хайх, тоо, хөнгөлөлт, төлбөр.
 * Борлуулалт бүр өөрийн id-тай тул сүлжээ тасраад дахин дарвал давхардахгүй (pos_checkout идемпотент).
 * Офлайн: бараа, үнийг төхөөрөмж дээрх каталогоос хайж, борлуулалтыг дараалалд хадгална (OfflineBar синк хийнэ).
 */
export function SalePanel({
  orgId,
  branchId,
  shiftId,
  branchCode,
  deviceCode,
  onDone,
}: {
  orgId: string;
  branchId: string;
  shiftId: string;
  branchCode: string;
  deviceCode: string;
  onDone: (r: ReceiptData) => void;
}) {
  const online = useOnline();
  const [query, setQuery] = useState('');
  const [catalog, setCatalog] = useState<Catalog | null>(null);
  const t = useTranslations('pos');
  const te = useTranslations('errors');
  const [code, setCode] = useState('');
  const [lines, setLines] = useState<Line[]>([]);
  const [method, setMethod] = useState<PaymentMethod>('cash');
  const [tendered, setTendered] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const saleId = useRef<string | null>(null);
  const scanRef = useRef<HTMLInputElement>(null);

  const discs = lines.map(lineDisc);
  const badLine = lines.findIndex((l, i) => {
    const d = discs[i];
    return d === null || d === undefined || d > lineGross(l);
  });
  const total = badLine >= 0 ? null : add(...lines.map((l, i) => (lineGross(l) - (discs[i] as Minor)) as Minor));
  const paid = tendered.trim() === '' ? null : parseMoney(tendered);
  const change = method === 'cash' && total !== null && paid !== null && paid >= total ? paid - total : null;

  const addLine = (v: Omit<Line, 'key' | 'qty' | 'discount'>) => {
    saleId.current = null;
    setError(null);
    setLines((ls) => {
      const same = ls.find((l) => l.variantId === v.variantId && l.unitId === v.unitId && l.price === v.price);
      if (same) return ls.map((l) => (l === same ? { ...l, qty: l.qty + 1 } : l));
      return [...ls, { ...v, key: crypto.randomUUID(), qty: 1, discount: '' }];
    });
  };

  async function scan(e: React.FormEvent) {
    e.preventDefault();
    const value = code.trim();
    if (!value) return;
    setCode('');
    await addByCode(value);
  }

  async function offlineCatalog() {
    const c = catalog ?? (await loadCatalog(branchId).catch(() => undefined)) ?? null;
    if (c) setCatalog(c);
    return c;
  }

  function addFromCatalog(it: CatalogItem, unitId: string | null, factor: number) {
    addLine({
      variantId: it.variant_id,
      unitId,
      label: it.label,
      sku: it.sku,
      price: multiply(minor(it.price), factor),
    });
  }

  async function addOffline(value: string) {
    const c = await offlineCatalog();
    if (!c) return setError(t('offline.noCatalog'));
    const hit = findInCatalog(c, value);
    if (!hit) return setError(t('notFound', { code: value }));
    addFromCatalog(hit.item, hit.unitId, hit.factor);
  }

  async function addByCode(value: string) {
    if (!navigator.onLine) return addOffline(value);
    const { data, error: err } = await createClient().rpc('pos_lookup', { p_branch: branchId, p_code: value });
    if (err && isNetworkError(err)) return addOffline(value);
    if (err) return setError(te(errorKey(err)));
    if (!data) return setError(t('notFound', { code: value }));
    const hit = data as { variant_id: string; unit_id: string | null; label: string; sku: string; price: unknown };
    if (hit.price == null) return setError(t('noPrice', { name: hit.label }));
    addLine({
      variantId: hit.variant_id,
      unitId: hit.unit_id,
      label: hit.label,
      sku: hit.sku,
      price: minor(hit.price),
    });
  }

  function pick(v: PickedVariant) {
    if (v.price == null) return setError(t('noPrice', { name: v.label }));
    addLine({ variantId: v.variantId, unitId: null, label: v.label, sku: v.sku, price: minor(v.price) });
    scanRef.current?.focus();
  }

  const update = (key: string, patch: Partial<Line>) => {
    saleId.current = null;
    setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...patch } : l)).filter((l) => l.qty > 0));
  };

  async function checkout() {
    setError(null);
    if (!lines.length) return setError(te('sale.empty'));
    if (total === null) return setError(t('fixLines'));
    if (method === 'cash' && paid !== null && paid < total) return setError(t('notEnough'));
    saleId.current ??= crypto.randomUUID();
    setBusy(true);
    const items = lines.map((l, i) => ({
      variant_id: l.variantId,
      unit_id: l.unitId,
      qty: String(l.qty),
      unit_price: toDecimalString(l.price),
      discount_amount: toDecimalString(discs[i] as Minor),
    }));
    const payments = [
      {
        method,
        amount: toDecimalString(total),
        tendered: method === 'cash' && paid !== null ? toDecimalString(paid) : null,
      },
    ];
    if (!navigator.onLine) return checkoutOffline(saleId.current, items, payments);
    const supabase = createClient();
    const { data, error: err } = await supabase.rpc('pos_checkout', {
      p: { id: saleId.current, shift_id: shiftId, items, payments },
    });
    if (err && isNetworkError(err)) return checkoutOffline(saleId.current, items, payments);
    if (err) {
      setBusy(false);
      return setError(te(errorKey(err)));
    }
    const { data: receipt } = await supabase.rpc('pos_receipt', {
      p_org: orgId,
      p: { id: (data as { id: string }).id },
    });
    setBusy(false);
    setLines([]);
    setTendered('');
    saleId.current = null;
    if (receipt) onDone(receipt as ReceiptData);
  }

  /**
   * Интернэтгүй: борлуулалтыг төхөөрөмжид хадгалж, баримтыг шууд өгнө. Сүлжээ тасарсан хариугүй хүсэлт
   * серверт хүрсэн байж болох ч id нь ижил тул синк давхардуулахгүй (pos_sync_sale идемпотент).
   */
  async function checkoutOffline(id: string, items: QueuedSale['items'], payments: QueuedSale['payments']) {
    const sale: QueuedSale = {
      id,
      org_id: orgId,
      branch_id: branchId,
      shift_id: shiftId,
      receipt_no: offlineReceiptNo(branchCode, deviceCode),
      sold_at: new Date().toISOString(),
      items,
      payments,
    };
    try {
      await enqueueSale(sale);
    } catch {
      setBusy(false);
      return setError(t('offline.storageFailed'));
    }
    const c = await offlineCatalog();
    const names = new Map(lines.map((l) => [l.variantId, { label: l.label, sku: l.sku }]));
    const header = c ?? {
      org: { name: '', legal_name: '', registry_no: null },
      branch: { code: branchCode, name: '', address: null, phone: null },
    };
    setBusy(false);
    setLines([]);
    setTendered('');
    saleId.current = null;
    onDone(offlineReceipt(sale, header, deviceCode, names));
  }

  const offlineHits = !online && catalog ? searchCatalog(catalog, query) : [];

  return (
    <div className="grid gap-4 lg:grid-cols-3">
      <div className="flex flex-col gap-4 lg:col-span-2">
        <Card className="flex flex-col gap-3 p-4">
          <form onSubmit={scan} className="flex gap-2">
            <label htmlFor="pos-scan" className="sr-only">
              {t('scan')}
            </label>
            <Input
              id="pos-scan"
              ref={scanRef}
              autoFocus
              autoComplete="off"
              inputMode="text"
              placeholder={t('scanPlaceholder')}
              value={code}
              onChange={(e) => setCode(e.target.value)}
              disabled={busy}
            />
            <Button type="submit" variant="secondary" disabled={busy || !code.trim()}>
              <ScanBarcode aria-hidden size={16} />
              {t('add')}
            </Button>
          </form>
          <CameraScanner onCode={(value) => void addByCode(value)} disabled={busy} />
          {online ? (
            <VariantPicker orgId={orgId} branchId={branchId} onPick={pick} disabled={busy} />
          ) : (
            <div className="flex flex-col gap-2">
              <label htmlFor="pos-offline-search" className="flex items-center gap-1.5 text-sm font-medium">
                <CloudOff aria-hidden size={14} />
                {t('offline.search')}
              </label>
              <Input
                id="pos-offline-search"
                autoComplete="off"
                placeholder={t('offline.searchPlaceholder')}
                value={query}
                onFocus={() => void offlineCatalog()}
                onChange={(e) => {
                  setQuery(e.target.value);
                  void offlineCatalog();
                }}
                disabled={busy}
              />
              {offlineHits.length ? (
                <ul className="flex flex-col divide-y divide-border rounded-md border border-border">
                  {offlineHits.map((it) => (
                    <li key={it.variant_id}>
                      <button
                        type="button"
                        className="flex w-full items-baseline justify-between gap-2 px-3 py-2 text-left text-sm hover:bg-surface-sunken"
                        onClick={() => {
                          addFromCatalog(it, null, 1);
                          setQuery('');
                          scanRef.current?.focus();
                        }}
                      >
                        <span>
                          {it.label} <span className="num text-xs text-muted">{it.sku}</span>
                        </span>
                        <span className="num">{formatMoney(minor(it.price))}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              ) : null}
            </div>
          )}
        </Card>

        <Card className="overflow-x-auto">
          {lines.length === 0 ? (
            <p className="p-6 text-center text-sm text-muted">{t('emptyCart')}</p>
          ) : (
            <table className="w-full text-left text-sm">
              <thead className="border-b border-border text-muted">
                <tr>
                  <th className="px-3 py-2 font-medium">{t('product')}</th>
                  <th className="w-36 px-3 py-2 text-center font-medium">{t('qty')}</th>
                  <th className="w-32 px-3 py-2 text-right font-medium">{t('discount')}</th>
                  <th className="w-28 px-3 py-2 text-right font-medium">{t('lineTotal')}</th>
                  <th className="w-10" />
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {lines.map((l, i) => {
                  const d = discs[i];
                  const bad = i === badLine;
                  return (
                    <tr key={l.key}>
                      <td className="px-3 py-2">
                        <span className="block font-medium">{l.label}</span>
                        <span className="num text-xs text-muted">
                          {l.sku} · {formatMoney(l.price)}
                        </span>
                      </td>
                      <td className="px-3 py-2">
                        <div className="flex items-center justify-center gap-1">
                          <Button
                            variant="ghost"
                            size="sm"
                            aria-label={t('less', { name: l.label })}
                            onClick={() => update(l.key, { qty: l.qty - 1 })}
                            disabled={busy}
                          >
                            <Minus aria-hidden size={14} />
                          </Button>
                          <span className="num w-8 text-center">{l.qty}</span>
                          <Button
                            variant="ghost"
                            size="sm"
                            aria-label={t('more', { name: l.label })}
                            onClick={() => update(l.key, { qty: l.qty + 1 })}
                            disabled={busy}
                          >
                            <Plus aria-hidden size={14} />
                          </Button>
                        </div>
                      </td>
                      <td className="px-3 py-2">
                        <MoneyInput
                          aria-label={t('discountOf', { name: l.label })}
                          className="num h-9 text-right"
                          value={l.discount}
                          aria-invalid={bad || undefined}
                          onValueChange={(v) => update(l.key, { discount: v })}
                          disabled={busy}
                        />
                      </td>
                      <td className="num px-3 py-2 text-right whitespace-nowrap">
                        {bad || d == null ? (
                          <span className="text-danger">{t('badLine')}</span>
                        ) : (
                          formatMoney((lineGross(l) - d) as Minor)
                        )}
                      </td>
                      <td className="px-1 py-2 text-right">
                        <Button
                          variant="ghost"
                          size="sm"
                          aria-label={t('remove', { name: l.label })}
                          onClick={() => update(l.key, { qty: 0 })}
                          disabled={busy}
                        >
                          <Trash2 aria-hidden size={16} />
                        </Button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </Card>
      </div>

      <Card className="flex h-fit flex-col gap-4 p-4">
        <p className="flex items-baseline justify-between">
          <span className="text-muted">{t('total')}</span>
          <span className="num text-2xl font-semibold">{total === null ? '—' : formatMoney(total)}</span>
        </p>
        <div className="grid grid-cols-3 gap-2" role="radiogroup" aria-label={t('payment')}>
          {PAYMENTS.map((p) => (
            <Button
              key={p}
              role="radio"
              aria-checked={method === p}
              variant={method === p ? 'primary' : 'secondary'}
              size="sm"
              onClick={() => setMethod(p)}
              disabled={busy}
            >
              {t(`payments.${p}`)}
            </Button>
          ))}
        </div>
        {method === 'cash' ? (
          <div className="flex flex-col gap-1">
            <label htmlFor="pos-tendered" className="text-sm font-medium">
              {t('tendered')}
            </label>
            <MoneyInput
              id="pos-tendered"
              className="num text-right"
              value={tendered}
              onValueChange={setTendered}
              disabled={busy}
            />
            {change !== null ? (
              <p className="num text-sm">
                {t('change')}: <span className="font-semibold">{formatMoney(change as Minor)}</span>
              </p>
            ) : null}
          </div>
        ) : null}
        <Button className="h-12 text-base" onClick={checkout} disabled={busy || lines.length === 0 || total === null}>
          {busy ? <LoaderCircle aria-hidden size={16} className="animate-spin motion-reduce:animate-none" /> : null}
          {t('checkout')}
        </Button>
        {error ? (
          <p className="flex items-center gap-1.5 text-sm text-danger" role="alert">
            <CircleAlert aria-hidden size={14} />
            {error}
          </p>
        ) : null}
      </Card>
    </div>
  );
}
