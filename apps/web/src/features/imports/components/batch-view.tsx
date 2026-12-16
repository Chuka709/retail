'use client';
import { IMPORT_FIELDS, type ImportEntity, type ImportField, type RowError } from '@retail/shared/import';
import { formatNumber } from '@retail/shared/number';
import { ChevronLeft, ChevronRight, CircleAlert, Download, LoaderCircle, Pencil, RotateCcw, Undo2 } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { Fragment, useCallback, useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { cn } from '@/lib/cn';
import { errorKey } from '@/lib/errors';
import {
  type BatchRow,
  commitBatch,
  discardBatch,
  type FixPayload,
  fetchAllErrorRows,
  fetchRows,
  fetchStillErrors,
  fixRows,
  type RowStatus,
  rollbackBatch,
  validateBatch,
} from '../lib/client';
import { groupDecimal, money } from '../lib/format';
import type { Batch, FixOptions } from '../server/queries';
import { ProgressBar } from './progress-bar';
import { RowEditor } from './row-editor';
import { UnknownPanel } from './unknown-panel';

type Filter = 'all' | RowStatus;
type FixResult = { total: number; still: BatchRow[] } | null;
type Work = { label: 'validate' | 'commit' | 'rollback'; done: number; total: number } | null;

const COLS: Record<ImportEntity, ImportField[]> = {
  products: ['name', 'sku', 'barcode', 'category', 'price'],
  stock: ['branch', 'sku', 'barcode', 'qty'],
  sales: ['receipt', 'sold_at', 'branch', 'sku', 'qty', 'price'],
};
const NUMERIC: ReadonlySet<ImportField> = new Set(['price', 'qty', 'discount']);

/**
 * Багцын хуудас: тоо (шинэ/шинэчлэгдэх/өөрчлөлтгүй/алдаатай), мөрүүдийг 50-аар харах,
 * алдаатай мөрийг CSV-ээр татах, батлах, 7 хоногийн дотор буцаах.
 * Батлах, буцаахыг хэсэгчилж дуудна; хуудас хаагдсан ч дахин нээгээд «Үргэлжлүүлэх» дарна.
 */
export function BatchView({
  batch,
  canRollback,
  listHref,
  orgId,
  fixOptions,
}: {
  batch: Batch;
  canRollback: boolean;
  listHref: string;
  orgId: string;
  /** Байвал алдаатай мөрийг засах, алгасах боломжтой (батлахаас өмнө). */
  fixOptions: FixOptions | null;
}) {
  const t = useTranslations('imports');
  const te = useTranslations('errors');
  const router = useRouter();
  const [filter, setFilter] = useState<Filter>(batch.error_rows > 0 && batch.status === 'validated' ? 'error' : 'all');
  const [page, setPage] = useState(0);
  const [rows, setRows] = useState<BatchRow[] | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const [work, setWork] = useState<Work>(null);
  const [error, setError] = useState<string | null>(null);
  const [confirmRollback, setConfirmRollback] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [editing, setEditing] = useState<number | null>(null);
  const [version, setVersion] = useState(0);
  const [fixResult, setFixResult] = useState<FixResult>(null);
  const req = useRef(0);

  const entity = batch.entity;
  const ready =
    batch.status === 'validated' ||
    batch.status === 'committed' ||
    batch.status === 'committing' ||
    batch.status === 'rolled_back';
  const toCommit = batch.new_rows + batch.updated_rows;
  const canFix = batch.status === 'validated' && fixOptions !== null;

  // biome-ignore lint/correctness/useExhaustiveDependencies: version нь засварын дараа дахин ачаалах дохио
  const load = useCallback(async () => {
    const my = ++req.current;
    setLoadError(false);
    try {
      const r = await fetchRows(batch.id, filter === 'all' ? null : filter, page);
      if (my !== req.current) return;
      setRows(r.rows);
      setHasMore(r.hasMore);
    } catch {
      if (my === req.current) setLoadError(true);
    }
  }, [batch.id, filter, page, version]);

  useEffect(() => {
    if (ready) void load();
  }, [ready, load]);

  /** Засвар, алгасалтыг нэг дуудлагаар хадгалаад нөлөөлсөн мөрүүдийг л дахин шалгана. */
  async function fix(p: FixPayload) {
    setError(null);
    setFixResult(null);
    setWork({ label: 'validate', done: 0, total: batch.total_rows });
    try {
      const r = await fixRows(batch.id, p);
      if (r.status === 'parsing') {
        await validateBatch(batch.id, (done, total) => setWork({ label: 'validate', done, total }));
      }
      // Засагдсан мөрүүдээс алдаатай хэвээр үлдсэнийг тайлбарлана (жишээ нь салбар солиход файлд давхардах).
      const touched = p.skip || p.unskip ? [] : (r.rows ?? []);
      const still = await fetchStillErrors(batch.id, touched);
      if (touched.length > 0) setFixResult({ total: touched.length, still });
      // Нэг мөрийг засаад алдаатай хэвээр бол маягтыг нээлттэй үлдээж шинэ алдааг нь харуулна.
      if (!(p.rows?.length === 1 && still.some((x) => x.row_no === p.rows?.[0]?.row_no))) setEditing(null);
      setVersion((v) => v + 1);
      router.refresh();
    } catch (err) {
      setError(te(errorKey(err as { hint?: string; code?: string })));
    } finally {
      setWork(null);
    }
  }

  async function run(label: 'validate' | 'commit' | 'rollback') {
    setError(null);
    setConfirmRollback(false);
    setWork({ label, done: 0, total: batch.total_rows });
    const onProgress = (done: number, total: number) => setWork({ label, done, total });
    try {
      if (label === 'validate') await validateBatch(batch.id, onProgress);
      else if (label === 'commit') await commitBatch(batch.id, onProgress);
      else await rollbackBatch(batch.id, onProgress);
      router.refresh();
    } catch (err) {
      setError(te(errorKey(err as { hint?: string; code?: string })));
    } finally {
      setWork(null);
    }
  }

  async function discard() {
    setError(null);
    try {
      await discardBatch(batch.id);
      router.push(listHref);
      router.refresh();
    } catch (err) {
      setError(te(errorKey(err as { hint?: string; code?: string })));
    }
  }

  async function downloadErrors() {
    setDownloading(true);
    try {
      const all = await fetchAllErrorRows(batch.id);
      const fields = IMPORT_FIELDS[entity].map((f) => f.key);
      const esc = (v: string) => (/[",\n;]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
      const lines = [
        [t('table.row'), ...fields.map((k) => t(`fields.${k}`)), t('table.problem')].map(esc).join(','),
        ...all.map((r) =>
          [String(r.row_no), ...fields.map((k) => r.raw[k] ?? ''), errorText(r.errors)].map(esc).join(','),
        ),
      ];
      const blob = new Blob([`﻿${lines.join('\r\n')}`], { type: 'text/csv;charset=utf-8' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `${(batch.file_name ?? 'import').replace(/\.[^.]+$/, '')}-${t('errorsFileSuffix')}.csv`;
      a.click();
      URL.revokeObjectURL(a.href);
    } catch {
      setError(te('generic'));
    } finally {
      setDownloading(false);
    }
  }

  const errorText = (errs: RowError[] | null) =>
    (errs ?? []).map((e) => `${t(`fields.${e.field}`)}: ${t(`err.${e.code}`)}`).join('; ');

  const change = (r: BatchRow): string => {
    if (r.status === 'error') return errorText(r.errors);
    if (r.status === 'unchanged') return t(`unchanged.${entity}`);
    const n = (r.normalized ?? {}) as Record<string, unknown>;
    const cur = (n.current ?? null) as Record<string, unknown> | null;
    if (entity === 'stock') {
      return `${cur?.qty == null ? '—' : groupDecimal(cur.qty)} → ${groupDecimal(n.qty)}`;
    }
    if (entity === 'products' && r.status === 'update' && cur) {
      const parts: string[] = [];
      const diff = (k: string, show: (v: unknown) => string = String) => {
        if (
          n[k] != null &&
          String(n[k]).trim().toLowerCase() !==
            String(cur[k] ?? '')
              .trim()
              .toLowerCase()
        )
          parts.push(`${t(`fields.${k}`)} ${cur[k] == null ? '—' : show(cur[k])} → ${show(n[k])}`);
      };
      diff('name');
      diff('category');
      diff('brand');
      diff('unit');
      diff('vat', (v) => t(`vat.${String(v)}`));
      if (n.price != null && money(n.price) !== money(cur.price)) {
        parts.push(`${t('fields.price')} ${cur.price == null ? '—' : money(cur.price)} → ${money(n.price)}`);
      }
      if (n.barcode != null && cur.barcode_present === false) parts.push(t('barcodeAdded'));
      return parts.join(' · ');
    }
    return t(`newText.${entity}`);
  };

  const cell = (r: BatchRow, k: ImportField) => {
    const v = r.raw[k];
    if (v == null) return '';
    const n = (r.normalized ?? {}) as Record<string, unknown>;
    if (k === 'price' && n.price != null) return money(n.price);
    if (k === 'qty' && n.qty != null) return groupDecimal(n.qty);
    if (k === 'sold_at' && typeof n.sold_at === 'string') return n.sold_at.replace('T', ' ').slice(0, 16);
    return v;
  };

  const tabs: { key: Filter; count: number | null }[] = [
    { key: 'all', count: null },
    { key: 'new', count: batch.new_rows },
    { key: 'update', count: batch.updated_rows },
    { key: 'unchanged', count: batch.unchanged_rows },
    { key: 'error', count: batch.error_rows },
    { key: 'skipped', count: batch.skipped_rows },
  ];
  const visibleTabs = tabs.filter((x) => x.key === 'all' || (x.count ?? 0) > 0 || x.key === filter);

  return (
    <div className="flex flex-col gap-4">
      <Card className="flex flex-col gap-4 p-5">
        {batch.status === 'parsing' ? (
          <Notice tone="warning" title={t('state.parsingTitle')} lead={t('state.parsingLead')} />
        ) : null}
        {batch.status === 'committing' ? (
          <Notice tone="warning" title={t('state.committingTitle')} lead={t('state.committingLead')} />
        ) : null}
        {batch.status === 'failed' ? (
          <Notice tone="danger" title={t('state.failedTitle')} lead={t('state.failedLead')} />
        ) : null}
        {batch.status === 'committed' ? (
          <Notice
            tone="success"
            title={t('state.committedTitle', { count: batch.committed_rows })}
            lead={canRollback ? t('state.committedLead') : t('state.committedOld')}
          />
        ) : null}
        {batch.status === 'rolled_back' ? (
          <Notice tone="info" title={t('state.rolledBackTitle')} lead={t('state.rolledBackLead')} />
        ) : null}

        {ready ? (
          <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <Stat label={t('count.new')} value={batch.new_rows} />
            <Stat label={t('count.update')} value={batch.updated_rows} />
            <Stat label={t('count.unchanged')} value={batch.unchanged_rows} />
            <Stat label={t('count.error')} value={batch.error_rows} danger={batch.error_rows > 0} />
          </dl>
        ) : null}

        {canFix && batch.error_rows > 0 && fixOptions ? (
          <UnknownPanel
            batchId={batch.id}
            orgId={orgId}
            options={fixOptions}
            version={version}
            busy={!!work}
            branchesHref={listHref.replace(/\/imports$/, '/branches')}
            onReplace={(replace) => void fix({ replace })}
          />
        ) : null}

        {fixResult && !work ? <FixNotice result={fixResult} errorText={errorText} /> : null}

        {work ? (
          <ProgressBar
            label={t(`wizard.phase.${work.label}`)}
            done={work.done}
            total={work.total}
            note={t('wizard.keepOpen')}
          />
        ) : null}

        {error ? (
          <p className="flex items-center gap-1.5 text-sm text-danger" role="alert">
            <CircleAlert aria-hidden size={14} />
            {error}
          </p>
        ) : null}

        {confirmRollback ? (
          <div className="flex flex-col gap-3 rounded-sm border border-border-strong bg-surface-sunken p-4">
            <p className="text-sm font-medium">{t('rollback.confirmTitle')}</p>
            <p className="text-sm text-muted">{t(`rollback.confirmLead.${entity}`)}</p>
            <div className="flex flex-wrap gap-2">
              <Button variant="danger" onClick={() => run('rollback')}>
                {t('rollback.confirm')}
              </Button>
              <Button variant="secondary" onClick={() => setConfirmRollback(false)}>
                {t('rollback.cancel')}
              </Button>
            </div>
          </div>
        ) : null}

        <div className="flex flex-wrap items-center gap-2">
          {batch.status === 'validated' ? (
            <>
              <Button onClick={() => run('commit')} disabled={!!work || toCommit === 0}>
                {work?.label === 'commit' ? (
                  <LoaderCircle aria-hidden size={16} className="animate-spin motion-reduce:animate-none" />
                ) : null}
                {t('commit', { count: toCommit })}
              </Button>
              <Button variant="ghost" onClick={discard} disabled={!!work}>
                {t('discard')}
              </Button>
            </>
          ) : null}
          {batch.status === 'parsing' ? (
            <>
              <Button onClick={() => run('validate')} disabled={!!work}>
                {t('continueValidate')}
              </Button>
              <Button variant="ghost" onClick={discard} disabled={!!work}>
                {t('discard')}
              </Button>
            </>
          ) : null}
          {batch.status === 'committing' ? (
            <Button onClick={() => run('commit')} disabled={!!work}>
              {t('continueCommit')}
            </Button>
          ) : null}
          {batch.status === 'committed' && canRollback && !confirmRollback ? (
            <Button variant="secondary" onClick={() => setConfirmRollback(true)} disabled={!!work}>
              <RotateCcw aria-hidden size={16} />
              {t('rollback.button')}
            </Button>
          ) : null}
          {batch.error_rows > 0 && ready ? (
            <Button variant="ghost" onClick={downloadErrors} disabled={downloading}>
              {downloading ? (
                <LoaderCircle aria-hidden size={16} className="animate-spin motion-reduce:animate-none" />
              ) : (
                <Download aria-hidden size={16} />
              )}
              {t('downloadErrors')}
            </Button>
          ) : null}
        </div>
        {batch.status === 'validated' && toCommit === 0 ? (
          <p className="text-sm text-muted">{t('nothingToCommit')}</p>
        ) : batch.status === 'validated' && batch.error_rows > 0 ? (
          <p className="text-sm text-muted">
            {t('errorsSkipped', { count: batch.error_rows })} {canFix ? t('fix.hint') : null}
          </p>
        ) : null}
      </Card>

      {ready ? (
        <Card className="overflow-hidden">
          <div
            role="tablist"
            aria-label={t('table.filter')}
            className="flex flex-wrap gap-2 border-b border-border p-3"
          >
            {visibleTabs.map((x) => (
              <button
                key={x.key}
                type="button"
                role="tab"
                aria-selected={filter === x.key}
                onClick={() => {
                  setFilter(x.key);
                  setPage(0);
                }}
                className={cn(
                  'inline-flex h-8 items-center gap-1.5 rounded-full border px-3 text-sm transition-colors',
                  filter === x.key
                    ? 'border-primary bg-primary-soft text-primary-soft-fg'
                    : 'border-border text-muted hover:bg-surface-sunken hover:text-text',
                )}
              >
                {t(`tab.${x.key}`)}
                {x.count != null ? <span className="num">{formatNumber(x.count)}</span> : null}
              </button>
            ))}
          </div>
          <div className={cn('overflow-x-auto transition-opacity', rows === null && 'opacity-60')}>
            {loadError ? (
              <div className="flex flex-col items-center gap-3 px-6 py-10 text-center">
                <p className="text-sm text-muted">{t('table.loadFailed')}</p>
                <Button variant="secondary" size="sm" onClick={() => void load()}>
                  {te('retry')}
                </Button>
              </div>
            ) : rows !== null && rows.length === 0 ? (
              <p className="px-6 py-10 text-center text-sm text-muted">{t('table.empty')}</p>
            ) : (
              <table className="w-full text-left text-sm">
                <thead className="border-b border-border text-muted">
                  <tr>
                    <th className="px-4 py-3 text-right font-medium">{t('table.row')}</th>
                    {COLS[entity].map((k) => (
                      <th key={k} className={cn('px-4 py-3 font-medium', NUMERIC.has(k) && 'text-right')}>
                        {t(`fields.${k}`)}
                      </th>
                    ))}
                    <th className="px-4 py-3 font-medium">{t('table.result')}</th>
                    {canFix ? (
                      <th className="px-4 py-3 font-medium">
                        <span className="sr-only">{t('fix.actions')}</span>
                      </th>
                    ) : null}
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {(rows ?? []).map((r) => (
                    <Fragment key={r.row_no}>
                      <tr className={cn(r.status === 'error' && 'bg-danger-bg/40')}>
                        <td className="num px-4 py-2.5 text-right text-muted">{r.row_no}</td>
                        {COLS[entity].map((k) => (
                          <td
                            key={k}
                            className={cn(
                              'max-w-56 truncate px-4 py-2.5',
                              NUMERIC.has(k) && 'num text-right whitespace-nowrap',
                              k !== 'name' && 'text-muted',
                            )}
                          >
                            {cell(r, k)}
                          </td>
                        ))}
                        <td className="min-w-56 px-4 py-2.5">
                          <span className="flex items-start gap-2">
                            <StatusDot status={r.status} label={r.status ? t(`status.${r.status}`) : ''} />
                            <span className={cn(r.status === 'error' ? 'text-danger' : 'text-muted')}>{change(r)}</span>
                          </span>
                        </td>
                        {canFix ? (
                          <td className="px-4 py-2.5">
                            <RowActions
                              row={r}
                              busy={!!work}
                              editing={editing === r.row_no}
                              onEdit={() => setEditing(editing === r.row_no ? null : r.row_no)}
                              onSkip={() => void fix({ skip: [r.row_no] })}
                              onUnskip={() => void fix({ unskip: [r.row_no] })}
                            />
                          </td>
                        ) : null}
                      </tr>
                      {canFix && fixOptions && editing === r.row_no && r.status === 'error' ? (
                        <tr>
                          <td colSpan={COLS[entity].length + 3} className="bg-surface-sunken p-3">
                            <RowEditor
                              key={`${r.row_no}:${JSON.stringify(r.raw)}:${JSON.stringify(r.errors)}`}
                              entity={entity}
                              row={r}
                              orgId={orgId}
                              options={fixOptions}
                              busy={!!work}
                              onCancel={() => setEditing(null)}
                              onSave={(v) => void fix({ rows: [{ row_no: r.row_no, ...v }] })}
                            />
                          </td>
                        </tr>
                      ) : null}
                    </Fragment>
                  ))}
                </tbody>
              </table>
            )}
          </div>
          {page > 0 || hasMore ? (
            <nav
              aria-label={t('table.pages')}
              className="flex items-center justify-between gap-3 border-t border-border p-3"
            >
              <Button variant="ghost" size="sm" disabled={page === 0} onClick={() => setPage((p) => p - 1)}>
                <ChevronLeft aria-hidden size={16} />
                {t('table.prev')}
              </Button>
              <span className="num text-sm text-muted">{t('table.pageN', { page: page + 1 })}</span>
              <Button variant="ghost" size="sm" disabled={!hasMore} onClick={() => setPage((p) => p + 1)}>
                {t('table.next')}
                <ChevronRight aria-hidden size={16} />
              </Button>
            </nav>
          ) : null}
        </Card>
      ) : null}
    </div>
  );
}

function FixNotice({
  result,
  errorText,
}: {
  result: { total: number; still: BatchRow[] };
  errorText: (e: RowError[] | null) => string;
}) {
  const t = useTranslations('imports');
  const fixed = result.total - result.still.length;
  if (result.still.length === 0) {
    return (
      <p role="status" className="rounded-sm bg-success-bg px-4 py-3 text-sm">
        {t('fix.resultOk', { n: formatNumber(fixed) })}
      </p>
    );
  }
  const reasons = [...new Set(result.still.map((r) => errorText(r.errors)))].slice(0, 3);
  const dup = result.still.some((r) => (r.errors ?? []).some((e) => e.code === 'dup_in_file'));
  return (
    <div role="status" className="flex flex-col gap-1 rounded-sm bg-warning-bg px-4 py-3">
      <p className="text-sm font-medium">
        {t('fix.resultStill', { n: formatNumber(result.total), m: formatNumber(result.still.length) })}
      </p>
      <ul className="flex flex-col gap-0.5 text-sm text-muted">
        {reasons.map((x) => (
          <li key={x}>
            {t('fix.rowsN', {
              rows: result.still
                .filter((r) => errorText(r.errors) === x)
                .map((r) => r.row_no)
                .slice(0, 8)
                .join(', '),
            })}{' '}
            {x}
          </li>
        ))}
      </ul>
      {dup ? <p className="text-sm text-muted">{t('fix.dupHint')}</p> : null}
    </div>
  );
}

function RowActions({
  row,
  busy,
  editing,
  onEdit,
  onSkip,
  onUnskip,
}: {
  row: BatchRow;
  busy: boolean;
  editing: boolean;
  onEdit: () => void;
  onSkip: () => void;
  onUnskip: () => void;
}) {
  const t = useTranslations('imports');
  if (row.status === 'skipped')
    return (
      <Button variant="ghost" size="sm" disabled={busy} onClick={onUnskip}>
        <Undo2 aria-hidden size={14} />
        {t('fix.unskip')}
      </Button>
    );
  if (row.status !== 'error') return null;
  return (
    <span className="flex gap-1 whitespace-nowrap">
      <Button
        variant={editing ? 'secondary' : 'ghost'}
        size="sm"
        disabled={busy}
        onClick={onEdit}
        aria-expanded={editing}
      >
        <Pencil aria-hidden size={14} />
        {t('fix.edit')}
      </Button>
      <Button variant="ghost" size="sm" disabled={busy} onClick={onSkip}>
        {t('fix.skip')}
      </Button>
    </span>
  );
}

function Stat({ label, value, danger }: { label: string; value: number; danger?: boolean }) {
  return (
    <div className="flex flex-col gap-0.5 rounded-sm bg-surface-sunken px-3 py-2.5">
      <dt className="text-sm text-muted">{label}</dt>
      <dd className={cn('num text-lg font-semibold', danger && 'text-danger')}>{formatNumber(value)}</dd>
    </div>
  );
}

const DOT: Record<RowStatus, string> = {
  new: 'bg-success',
  update: 'bg-primary',
  unchanged: 'bg-border-strong',
  error: 'bg-danger',
  skipped: 'bg-border-strong',
};

function StatusDot({ status, label }: { status: RowStatus | null; label: string }) {
  if (!status) return null;
  return (
    <span className="mt-1.5 inline-flex shrink-0" title={label}>
      <span aria-hidden className={cn('size-2 rounded-full', DOT[status])} />
      <span className="sr-only">{label}</span>
    </span>
  );
}

function Notice({
  tone,
  title,
  lead,
}: {
  tone: 'success' | 'warning' | 'danger' | 'info';
  title: string;
  lead: string;
}) {
  const bg = { success: 'bg-success-bg', warning: 'bg-warning-bg', danger: 'bg-danger-bg', info: 'bg-info-bg' }[tone];
  return (
    <div role="status" className={cn('flex flex-col gap-1 rounded-sm px-4 py-3', bg)}>
      <p className="text-sm font-medium">{title}</p>
      <p className="text-sm text-muted">{lead}</p>
    </div>
  );
}
