'use client';
import {
  guessMapping,
  IMPORT_FIELDS,
  IMPORT_MAX_ROWS,
  type ImportEntity,
  type ImportField,
  type Mapping,
  mappingByName,
  missingRequired,
  normalizeRow,
} from '@retail/shared/import';
import { formatNumber } from '@retail/shared/number';
import { CircleAlert, Download, FileSpreadsheet, LoaderCircle, Upload } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { type ChangeEvent, useId, useMemo, useState } from 'react';
import { Button, buttonClass } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Select } from '@/components/ui/input';
import { cn } from '@/lib/cn';
import { errorKey } from '@/lib/errors';
import { createBatch, type StageRow, stageRows, validateBatch } from '../lib/client';
import { FileReadError, type ParsedSheet, parseFile } from '../lib/parse-file';
import { ProgressBar } from './progress-bar';

type Phase =
  | { kind: 'idle' }
  | { kind: 'reading' }
  | { kind: 'mapping' }
  | { kind: 'working'; label: 'prepare' | 'upload' | 'validate'; done: number; total: number }
  | { kind: 'duplicate'; id: string };

/**
 * Импортын эхний хэсэг: төрөл → файл → баганыг тааруулах → илгээж шалгах.
 * Файлыг хөтөч задална; мөрүүдийг 2,000-аар илгээгээд серверээр шалгуулна, дараа нь багцын хуудас руу шилжинэ.
 */
export function ImportWizard({
  orgId,
  base,
  entity,
  previousMapping,
}: {
  orgId: string;
  base: string;
  entity: ImportEntity;
  previousMapping: Partial<Record<ImportField, string>> | null;
}) {
  const t = useTranslations('imports');
  const te = useTranslations('errors');
  const router = useRouter();
  const fileId = useId();
  const [file, setFile] = useState<File | null>(null);
  const [sheet, setSheet] = useState<ParsedSheet | null>(null);
  const [mapping, setMapping] = useState<Mapping>({});
  const [phase, setPhase] = useState<Phase>({ kind: 'idle' });
  const [error, setError] = useState<string | null>(null);

  const fields = IMPORT_FIELDS[entity];
  const missing = useMemo(() => missingRequired(entity, mapping), [entity, mapping]);
  const busy = phase.kind === 'reading' || phase.kind === 'working';

  async function onFile(e: ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0];
    if (!f) return;
    setError(null);
    setFile(f);
    setSheet(null);
    setPhase({ kind: 'reading' });
    try {
      const s = await parseFile(f);
      setSheet(s);
      setMapping(guessMapping(entity, s.headers, previousMapping));
      setPhase({ kind: 'mapping' });
    } catch (err) {
      setError(t(`fileErrors.${err instanceof FileReadError ? err.code : 'unreadable'}`));
      setPhase({ kind: 'idle' });
    }
  }

  async function start() {
    if (!sheet || !file || missing.length) return;
    setError(null);
    setPhase({ kind: 'working', label: 'prepare', done: 0, total: 0 });
    // Мөр бүрийг хэвшүүлнэ (хоосон мөрийг алгасна). Мөрийн дугаар нь файлынхтай таарна.
    const rows: StageRow[] = [];
    for (let i = 0; i < sheet.rows.length; i++) {
      const n = normalizeRow(entity, sheet.rows[i] ?? [], mapping);
      if (n) rows.push({ row_no: sheet.firstRowNo + i, ...n });
    }
    if (rows.length === 0) {
      setError(t('fileErrors.empty'));
      setPhase({ kind: 'mapping' });
      return;
    }
    if (rows.length > IMPORT_MAX_ROWS) {
      setError(t('fileErrors.too_many', { max: formatNumber(IMPORT_MAX_ROWS) }));
      setPhase({ kind: 'mapping' });
      return;
    }
    try {
      const created = await createBatch(orgId, {
        entity,
        fileName: file.name,
        sha256: sheet.sha256,
        mapping: mappingByName(mapping, sheet.headers),
        totalRows: rows.length,
      });
      if ('duplicate_of' in created) {
        setPhase({ kind: 'duplicate', id: created.duplicate_of.id });
        return;
      }
      const id = created.id;
      setPhase({ kind: 'working', label: 'upload', done: 0, total: rows.length });
      await stageRows(id, rows, (done, total) => setPhase({ kind: 'working', label: 'upload', done, total }));
      setPhase({ kind: 'working', label: 'validate', done: 0, total: rows.length });
      await validateBatch(id, (done, total) => setPhase({ kind: 'working', label: 'validate', done, total }));
      router.push(`${base}/${id}`);
    } catch (err) {
      setError(te(errorKey(err as { hint?: string; code?: string })));
      setPhase({ kind: 'mapping' });
    }
  }

  const sample = (idx: number | null | undefined) => {
    if (idx == null || !sheet) return '';
    for (const r of sheet.rows.slice(0, 20)) {
      const v = r[idx];
      if (v != null && String(v).trim() !== '')
        return v instanceof Date ? v.toISOString().slice(0, 16).replace('T', ' ') : String(v).slice(0, 40);
    }
    return '';
  };

  const columnLabel = (h: unknown, i: number) => {
    const name = String(h ?? '').trim();
    return name ? name : t('mapping.columnN', { n: i + 1 });
  };

  return (
    <div className="flex flex-col gap-4">
      <Card className="flex flex-col gap-4 p-5">
        <div className="flex flex-col gap-1">
          <h2 className="text-base font-semibold">{t('wizard.fileTitle')}</h2>
          <p className="text-sm text-muted">{t(`wizard.fileLead.${entity}`)}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <label
            htmlFor={fileId}
            className={cn(buttonClass('primary'), busy && 'pointer-events-none opacity-60', 'cursor-pointer')}
          >
            <Upload aria-hidden size={16} />
            {file ? t('wizard.chooseOther') : t('wizard.choose')}
          </label>
          <input
            id={fileId}
            type="file"
            accept=".xlsx,.csv,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
            className="sr-only"
            onChange={onFile}
            disabled={busy}
          />
          <a href={`/templates/${entity}.xlsx`} download className={buttonClass('ghost', 'sm')}>
            <Download aria-hidden size={16} />
            {t('wizard.templateXlsx')}
          </a>
          <a href={`/templates/${entity}.csv`} download className={buttonClass('ghost', 'sm')}>
            <Download aria-hidden size={16} />
            {t('wizard.templateCsv')}
          </a>
        </div>
        {file ? (
          <p className="flex items-center gap-2 text-sm text-muted">
            <FileSpreadsheet aria-hidden size={16} />
            <span className="truncate">{file.name}</span>
            {sheet ? <span className="num">· {t('wizard.rowCount', { count: sheet.rows.length })}</span> : null}
          </p>
        ) : (
          <p className="text-sm text-muted">{t('wizard.fileHint')}</p>
        )}
        {phase.kind === 'reading' ? (
          <p role="status" className="flex items-center gap-2 text-sm text-muted">
            <LoaderCircle aria-hidden size={16} className="animate-spin motion-reduce:animate-none" />
            {t('wizard.reading')}
          </p>
        ) : null}
      </Card>

      {sheet && phase.kind !== 'reading' ? (
        <Card className="flex flex-col gap-4 p-5">
          <div className="flex flex-col gap-1">
            <h2 className="text-base font-semibold">{t('mapping.title')}</h2>
            <p className="text-sm text-muted">{t('mapping.lead')}</p>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-border text-muted">
                <tr>
                  <th className="px-3 py-2 font-medium">{t('mapping.field')}</th>
                  <th className="px-3 py-2 font-medium">{t('mapping.column')}</th>
                  <th className="px-3 py-2 font-medium">{t('mapping.sample')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {fields.map((f) => {
                  const id = `map-${f.key}`;
                  const isMissing = missing.includes(f.key);
                  return (
                    <tr key={f.key}>
                      <td className="px-3 py-2 align-middle">
                        <label htmlFor={id} className="font-medium">
                          {t(`fields.${f.key}`)}
                        </label>
                        {f.required ? (
                          <span className="ml-1 text-muted">*</span>
                        ) : (
                          <span className="ml-1 text-muted">{t('mapping.optional')}</span>
                        )}
                        <span className="block text-xs text-muted">{t(`fieldHints.${f.key}`)}</span>
                      </td>
                      <td className="px-3 py-2 align-middle">
                        <Select
                          id={id}
                          className="h-9 min-w-48"
                          value={mapping[f.key] ?? ''}
                          aria-invalid={isMissing || undefined}
                          disabled={busy}
                          onChange={(e) => {
                            const v = e.target.value === '' ? null : Number(e.target.value);
                            setMapping((m) => {
                              const next: Mapping = { ...m, [f.key]: v };
                              // Нэг баганыг хоёр талбарт тааруулахгүй.
                              if (v != null)
                                for (const k of Object.keys(next) as ImportField[])
                                  if (k !== f.key && next[k] === v) next[k] = null;
                              return next;
                            });
                          }}
                        >
                          <option value="">{t('mapping.none')}</option>
                          {sheet.headers.map((h, i) => (
                            // biome-ignore lint/suspicious/noArrayIndexKey: баганын дараалал тогтмол
                            <option key={i} value={i}>
                              {columnLabel(h, i)}
                            </option>
                          ))}
                        </Select>
                      </td>
                      <td className="num max-w-56 truncate px-3 py-2 align-middle text-muted">
                        {sample(mapping[f.key])}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {missing.length ? (
            <p className="flex items-center gap-1.5 text-sm text-danger" role="alert">
              <CircleAlert aria-hidden size={14} />
              {entity !== 'products' && missing.includes('sku') && mapping.sku == null
                ? t('mapping.needCode')
                : t('mapping.missing', { fields: missing.map((k) => t(`fields.${k}`)).join(', ') })}
            </p>
          ) : null}

          {phase.kind === 'working' ? (
            <ProgressBar
              label={t(`wizard.phase.${phase.label}`)}
              done={phase.done}
              total={phase.total}
              note={t('wizard.keepOpen')}
            />
          ) : null}

          {phase.kind === 'duplicate' ? (
            <div
              role="alert"
              className="flex flex-col gap-2 rounded-sm border border-border-strong bg-surface-sunken p-4 text-sm"
            >
              <p className="font-medium">{t('wizard.duplicateTitle')}</p>
              <p className="text-muted">{t('wizard.duplicateLead')}</p>
              <Link
                href={`${base}/${phase.id}`}
                className="font-medium text-primary underline-offset-4 hover:underline"
              >
                {t('wizard.openPrevious')}
              </Link>
            </div>
          ) : null}

          {error ? (
            <p className="flex items-center gap-1.5 text-sm text-danger" role="alert">
              <CircleAlert aria-hidden size={14} />
              {error}
            </p>
          ) : null}

          <div className="flex flex-wrap items-center gap-2">
            <Button onClick={start} disabled={busy || missing.length > 0 || phase.kind === 'duplicate'}>
              {busy ? <LoaderCircle aria-hidden size={16} className="animate-spin motion-reduce:animate-none" /> : null}
              {t('wizard.check')}
            </Button>
            <p className="text-sm text-muted">{t('wizard.checkHint')}</p>
          </div>
        </Card>
      ) : null}
    </div>
  );
}
