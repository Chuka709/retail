'use client';
import { CircleAlert, CloudOff, FileBarChart, LoaderCircle, RefreshCw, Wifi } from 'lucide-react';
import { useFormatter, useTranslations } from 'next-intl';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { errorKey } from '@/lib/errors';
import { createClient } from '@/lib/supabase/browser';
import {
  type Catalog,
  dequeueSale,
  isNetworkError,
  listQueue,
  loadCatalog,
  markSaleError,
  QUEUE_EVENT,
  type QueuedSale,
  retryFailed,
  saveCatalog,
} from '../lib/offline';
import { OfflineReport } from './offline-report';
import { useOnline } from './use-online';

const CATALOG_MS = 5 * 60_000;
const SYNC_MS = 30_000;

/** POS хуудсыг (shell) service worker-т кэшлүүлнэ — офлайн үед дахин ачаалахад нээгдэнэ. */
export function cachePosPage() {
  if (typeof navigator === 'undefined' || !navigator.onLine || !navigator.serviceWorker) return;
  const assets = [
    ...performance.getEntriesByType('resource').map((e) => e.name),
    ...Array.from(document.querySelectorAll<HTMLScriptElement>('script[src]'), (s) => s.src),
    ...Array.from(document.querySelectorAll<HTMLLinkElement>('link[rel="stylesheet"]'), (l) => l.href),
  ].filter((u) => u.startsWith(location.origin) && u.includes('/_next/static/'));
  void navigator.serviceWorker
    .getRegistration()
    .then((reg) =>
      reg?.active?.postMessage({ type: 'cache-pos', page: location.pathname, assets: [...new Set(assets)] }),
    );
}

/**
 * Офлайн касс: онлайн/офлайн төлөв, каталогийг төхөөрөмжид татах (5 мин тутам), офлайн борлуулалтын
 * дарааллыг интернэт орохоор (болон 30 сек тутам) pos_sync_sale руу илгээх, зөрүүний тайлан.
 */
export function OfflineBar({ orgId, branchId }: { orgId: string; branchId: string }) {
  const t = useTranslations('pos.offline');
  const te = useTranslations('errors');
  const format = useFormatter();
  const online = useOnline();
  const [catalogAt, setCatalogAt] = useState<string | null>(null);
  const [queue, setQueue] = useState<QueuedSale[]>([]);
  const [syncing, setSyncing] = useState(false);
  const [negative, setNegative] = useState(0);
  const [showReport, setShowReport] = useState(false);
  const busy = useRef(false);

  // Service worker (зөвхөн production build — dev-д статик файл кэшлэхгүй)
  useEffect(() => {
    if (process.env.NODE_ENV !== 'production' || !('serviceWorker' in navigator)) return;
    navigator.serviceWorker
      .register('/sw.js')
      .then(() => navigator.serviceWorker.ready)
      .then(() => cachePosPage())
      .catch(() => {});
    void navigator.storage?.persist?.().catch(() => false);
    // Гарсан хэрэглэгчийн кэшлэсэн POS хуудсыг устгана (борлуулалтын дараалал хадгалагдана)
    void createClient()
      .auth.getSession()
      .then(({ data }) => {
        if (!data.session)
          void navigator.serviceWorker.getRegistration().then((reg) => reg?.active?.postMessage({ type: 'clear' }));
      });
  }, []);

  const reloadQueue = useCallback(() => {
    listQueue(orgId)
      .then(setQueue)
      .catch(() => {});
  }, [orgId]);

  useEffect(() => {
    reloadQueue();
    window.addEventListener(QUEUE_EVENT, reloadQueue);
    return () => window.removeEventListener(QUEUE_EVENT, reloadQueue);
  }, [reloadQueue]);

  // Каталог: эхлээд төхөөрөмж дээрхийг харуулж, онлайн бол шинэчилнэ
  useEffect(() => {
    if (!branchId) return;
    let stop = false;
    const refresh = async () => {
      const cached = await loadCatalog(branchId).catch(() => undefined);
      if (!stop && cached) setCatalogAt(cached.at);
      if (!navigator.onLine) return;
      const { data, error } = await createClient().rpc('pos_catalog', { p_branch: branchId });
      if (stop || error || !data) return;
      await saveCatalog(data as Catalog).catch(() => {});
      setCatalogAt((data as Catalog).at);
    };
    void refresh();
    const id = window.setInterval(refresh, CATALOG_MS);
    window.addEventListener('online', refresh);
    return () => {
      stop = true;
      window.clearInterval(id);
      window.removeEventListener('online', refresh);
    };
  }, [branchId]);

  const sync = useCallback(async () => {
    if (busy.current || !navigator.onLine) return;
    const pending = (await listQueue(orgId).catch(() => [] as QueuedSale[])).filter((q) => !q.error);
    if (!pending.length) return;
    busy.current = true;
    setSyncing(true);
    const supabase = createClient();
    let neg = 0;
    for (const s of pending) {
      const { data, error } = await supabase.rpc('pos_sync_sale', {
        p: {
          id: s.id,
          shift_id: s.shift_id,
          receipt_no: s.receipt_no,
          sold_at: s.sold_at,
          items: s.items,
          payments: s.payments,
        },
      });
      if (error) {
        if (isNetworkError(error)) break; // дараагийн оролдлогоор
        await markSaleError(s, errorKey(error));
        continue;
      }
      neg += ((data as { negative?: unknown[] } | null)?.negative ?? []).length;
      await dequeueSale(s.id);
    }
    busy.current = false;
    setSyncing(false);
    if (neg > 0) setNegative((n) => n + neg);
  }, [orgId]);

  const pendingCount = queue.filter((q) => !q.error).length;
  const failed = queue.filter((q) => q.error);

  useEffect(() => {
    if (!online || pendingCount === 0) return;
    void sync();
    const id = window.setInterval(() => void sync(), SYNC_MS);
    return () => window.clearInterval(id);
  }, [online, pendingCount, sync]);

  return (
    <div className="flex flex-col gap-3 print:hidden">
      <Card className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-2 text-sm">
        <span
          className={`flex items-center gap-1.5 font-medium ${online ? 'text-success' : 'text-warning'}`}
          role="status"
        >
          {online ? <Wifi aria-hidden size={16} /> : <CloudOff aria-hidden size={16} />}
          {online ? t('online') : t('offline')}
        </span>
        <span className="text-muted">
          {catalogAt
            ? t('catalogAt', { at: format.dateTime(new Date(catalogAt), { dateStyle: 'short', timeStyle: 'short' }) })
            : t('noCatalog')}
        </span>
        {pendingCount > 0 ? (
          <span className="flex items-center gap-1.5">
            {syncing ? (
              <LoaderCircle aria-hidden size={14} className="animate-spin motion-reduce:animate-none" />
            ) : null}
            {t('pending', { count: pendingCount })}
          </span>
        ) : null}
        <span className="ml-auto flex gap-2">
          {pendingCount > 0 ? (
            <Button size="sm" variant="secondary" onClick={() => void sync()} disabled={!online || syncing}>
              <RefreshCw aria-hidden size={14} />
              {t('syncNow')}
            </Button>
          ) : null}
          <Button
            size="sm"
            variant="ghost"
            aria-expanded={showReport}
            onClick={() => setShowReport((v) => !v)}
            disabled={!online}
          >
            <FileBarChart aria-hidden size={14} />
            {t('report')}
          </Button>
        </span>
      </Card>

      {!online ? <p className="text-sm text-muted">{t('offlineLead')}</p> : null}

      {negative > 0 ? (
        <p className="flex items-center gap-1.5 text-sm text-warning" role="status">
          <CircleAlert aria-hidden size={14} />
          {t('negativeAfterSync', { count: negative })}
          <Button size="sm" variant="ghost" onClick={() => setShowReport(true)}>
            {t('openReport')}
          </Button>
        </p>
      ) : null}

      {failed.length > 0 ? (
        <Card className="flex flex-col gap-1 p-4 text-sm" role="alert">
          <p className="flex items-center gap-1.5 font-medium text-danger">
            <CircleAlert aria-hidden size={14} />
            {t('failedTitle', { count: failed.length })}
          </p>
          <ul className="num list-inside list-disc text-muted">
            {failed.map((f) => (
              <li key={f.id}>
                {f.receipt_no}: {te(f.error ?? 'generic')}
              </li>
            ))}
          </ul>
          <p className="text-muted">{t('failedLead')}</p>
          <Button
            size="sm"
            variant="secondary"
            className="w-fit"
            onClick={() => void retryFailed(orgId)}
            disabled={!online || syncing}
          >
            <RefreshCw aria-hidden size={14} />
            {t('retry')}
          </Button>
        </Card>
      ) : null}

      {showReport && online ? <OfflineReport orgId={orgId} /> : null}
    </div>
  );
}
