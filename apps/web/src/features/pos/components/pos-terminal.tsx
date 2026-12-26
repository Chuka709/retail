'use client';
import { parseMoney, toDecimalString, ZERO } from '@retail/shared/money';
import { CircleAlert, LoaderCircle, Printer } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useEffect, useState } from 'react';
import { FormField } from '@/components/patterns/form-field';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Select } from '@/components/ui/input';
import { MoneyInput } from '@/components/ui/money-input';
import { errorKey } from '@/lib/errors';
import { createClient } from '@/lib/supabase/browser';
import type { ReceiptData, ShiftReport } from '../lib/money';
import { cachePosPage, OfflineBar } from './offline-bar';
import { Receipt } from './receipt';
import { ReturnPanel } from './return-panel';
import { SalePanel } from './sale-panel';
import { ShiftReportView } from './shift-report';
import { useOnline } from './use-online';

type Device = {
  id: string;
  branch_id: string;
  code: string;
  name: string;
  shift: { id: string; opened_by: string; business_date: string; opening_cash: string } | null;
};

/**
 * 1.8 Хөнгөн POS: касс сонгох → ээлж нээх → борлуулалт / буцаалт → баримт хэвлэх → ээлж хаах (Z-тайлан).
 * Офлайн (2-р шат): ээлжийг онлайн нээсний дараа интернэт тасарсан ч борлуулалт хийнэ (OfflineBar, IndexedDB).
 * Ээлж нээх/хаах, буцаалт онлайн үед л. И-баримт worker бэлэн болоход баримтад нэмэгдэнэ.
 */
export function PosTerminal({
  orgId,
  memberId,
  branches,
  devices,
}: {
  orgId: string;
  memberId: string | null;
  branches: { id: string; code: string; name: string }[];
  devices: Device[];
}) {
  const t = useTranslations('pos');
  const te = useTranslations('errors');
  const router = useRouter();
  const branchName = new Map(branches.map((b) => [b.id, `${b.code} · ${b.name}`]));
  const [deviceId, setDeviceId] = useState(
    () => devices.find((d) => d.shift?.opened_by === memberId)?.id ?? devices[0]?.id ?? '',
  );
  const device = devices.find((d) => d.id === deviceId);
  const [opening, setOpening] = useState('');
  const [counted, setCounted] = useState('');
  const [tab, setTab] = useState<'sale' | 'return' | 'close'>('sale');
  const [receipt, setReceipt] = useState<ReceiptData | null>(null);
  const [report, setReport] = useState<ShiftReport | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const online = useOnline();
  const shiftKey = devices.map((d) => d.shift?.id ?? '').join(',');

  // Ээлж нээгдэх/хаагдахад кэшлэсэн POS хуудсыг шинэчилнэ (офлайн үед дахин ачаалахад зөв ээлж харагдана)
  useEffect(() => {
    if (shiftKey !== undefined) cachePosPage();
  }, [shiftKey]);

  if (!devices.length) {
    return (
      <Card className="flex flex-col gap-1 p-6">
        <p className="text-base font-medium">{t('noDevicesTitle')}</p>
        <p className="text-sm text-muted">{t('noDevicesLead')}</p>
      </Card>
    );
  }

  const shift = device?.shift ?? null;
  const mine = shift && shift.opened_by === memberId;

  async function openShift(e: React.FormEvent) {
    e.preventDefault();
    const cash = opening.trim() === '' ? ZERO : parseMoney(opening);
    if (cash === null || cash < 0) return setError(te('pos.bad_amount'));
    setBusy(true);
    setError(null);
    const { error: err } = await createClient().rpc('pos_open_shift', {
      p_device: deviceId,
      p_opening_cash: toDecimalString(cash),
    });
    setBusy(false);
    if (err) return setError(te(errorKey(err)));
    setReport(null);
    router.refresh();
  }

  async function loadReport() {
    if (!shift) return;
    const { data, error: err } = await createClient().rpc('pos_shift_report', { p_shift: shift.id });
    if (err) return setError(te(errorKey(err)));
    setReport(data as ShiftReport);
  }

  async function closeShift(e: React.FormEvent) {
    e.preventDefault();
    if (!shift) return;
    const cash = parseMoney(counted);
    if (cash === null || cash < 0) return setError(te('pos.bad_amount'));
    if (!window.confirm(t('shift.closeConfirm'))) return;
    setBusy(true);
    setError(null);
    const { data, error: err } = await createClient().rpc('pos_close_shift', {
      p_shift: shift.id,
      p_counted_cash: toDecimalString(cash),
    });
    setBusy(false);
    if (err) return setError(te(errorKey(err)));
    setReport(data as ShiftReport);
    setCounted('');
    setTab('sale');
    router.refresh();
  }

  const printBtn = (
    <Button variant="secondary" onClick={() => window.print()}>
      <Printer aria-hidden size={16} />
      {t('print')}
    </Button>
  );

  const branchCode = branches.find((b) => b.id === device?.branch_id)?.code ?? '';

  return (
    <div className="flex flex-col gap-4">
      <OfflineBar orgId={orgId} branchId={device?.branch_id ?? ''} />
      <Card className="flex flex-col gap-3 p-4 sm:flex-row sm:items-end sm:justify-between">
        <FormField id="pos-device" label={t('device')}>
          <Select
            id="pos-device"
            className="sm:w-72"
            value={deviceId}
            onChange={(e) => {
              setDeviceId(e.target.value);
              setReceipt(null);
              setError(null);
            }}
            disabled={busy || !online}
          >
            {devices.map((d) => (
              <option key={d.id} value={d.id}>
                {branchName.get(d.branch_id) ?? '—'} · {d.code} {d.name}
                {d.shift ? ` (${t('openShort')})` : ''}
              </option>
            ))}
          </Select>
        </FormField>
        {mine ? (
          <div className="flex gap-2" role="tablist" aria-label={t('modes')}>
            {(['sale', 'return', 'close'] as const).map((k) => (
              <Button
                key={k}
                role="tab"
                aria-selected={tab === k}
                variant={tab === k ? 'primary' : 'secondary'}
                size="sm"
                disabled={!online && k !== 'sale'}
                onClick={() => {
                  setTab(k);
                  setReceipt(null);
                  setError(null);
                  if (k === 'close') void loadReport();
                }}
              >
                {t(`tabs.${k}`)}
              </Button>
            ))}
          </div>
        ) : null}
      </Card>

      {error ? (
        <p className="flex items-center gap-1.5 text-sm text-danger" role="alert">
          <CircleAlert aria-hidden size={14} />
          {error}
        </p>
      ) : null}

      {receipt ? (
        <div className="flex flex-col items-center gap-3">
          <Receipt data={receipt} />
          <div className="flex gap-2">
            {printBtn}
            <Button onClick={() => setReceipt(null)}>{t('next')}</Button>
          </div>
        </div>
      ) : !shift ? (
        <div className="flex flex-col gap-4">
          {report ? (
            <div className="flex flex-col items-center gap-3">
              <ShiftReportView report={report} />
              {printBtn}
            </div>
          ) : null}
          <Card className="mx-auto flex w-full max-w-md flex-col gap-4 p-6">
            <h2 className="text-lg font-semibold">{t('shift.openTitle')}</h2>
            <form onSubmit={openShift} className="flex flex-col gap-4">
              <FormField id="pos-opening" label={t('shift.openingCash')} hint={t('shift.openingHint')}>
                <MoneyInput
                  id="pos-opening"
                  className="num text-right"
                  value={opening}
                  onValueChange={setOpening}
                  disabled={busy}
                />
              </FormField>
              <Button type="submit" disabled={busy || !online}>
                {busy ? (
                  <LoaderCircle aria-hidden size={16} className="animate-spin motion-reduce:animate-none" />
                ) : null}
                {t('shift.open')}
              </Button>
              {!online ? <p className="text-sm text-muted">{t('offline.needOnline')}</p> : null}
            </form>
          </Card>
        </div>
      ) : !mine ? (
        <Card className="p-6">
          <p className="text-sm text-muted">{t('shift.taken')}</p>
        </Card>
      ) : tab === 'sale' || !online ? (
        <SalePanel
          orgId={orgId}
          branchId={device?.branch_id ?? ''}
          shiftId={shift.id}
          branchCode={branchCode}
          deviceCode={device?.code ?? ''}
          onDone={setReceipt}
        />
      ) : tab === 'return' ? (
        <ReturnPanel orgId={orgId} shiftId={shift.id} onDone={setReceipt} />
      ) : (
        <div className="grid gap-4 lg:grid-cols-2">
          {report ? <ShiftReportView report={report} /> : <p className="text-sm text-muted">{t('loading')}</p>}
          <Card className="flex h-fit flex-col gap-4 p-6">
            <h2 className="text-lg font-semibold">{t('shift.closeTitle')}</h2>
            <form onSubmit={closeShift} className="flex flex-col gap-4">
              <FormField id="pos-counted" label={t('shift.countedCash')} hint={t('shift.countedHint')}>
                <MoneyInput
                  id="pos-counted"
                  className="num text-right"
                  value={counted}
                  onValueChange={setCounted}
                  disabled={busy}
                  required
                />
              </FormField>
              <Button type="submit" variant="danger" disabled={busy || counted.trim() === ''}>
                {busy ? (
                  <LoaderCircle aria-hidden size={16} className="animate-spin motion-reduce:animate-none" />
                ) : null}
                {t('shift.close')}
              </Button>
            </form>
          </Card>
        </div>
      )}
    </div>
  );
}
