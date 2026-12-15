'use client';
import { CircleCheck, Monitor } from 'lucide-react';
import { useFormatter, useTranslations } from 'next-intl';
import { useActionState } from 'react';
import { describedBy, FormField } from '@/components/patterns/form-field';
import { Button, buttonClass } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { type FormState, saveDeviceAction, setDeviceArchivedAction } from '../server/actions';
import type { Device } from '../server/queries';

/** Салбарын касс/төхөөрөмж: жагсаалт + нэмэх. Код нь баримтын дугаарт орно (S01-K1-000123). */
export function DeviceSection({
  orgId,
  slug,
  branchId,
  branchCode,
  devices,
  canManage,
  suggestedCode,
}: {
  orgId: string;
  slug: string;
  branchId: string;
  branchCode: string;
  devices: Device[];
  canManage: boolean;
  suggestedCode: string;
}) {
  const t = useTranslations();
  const format = useFormatter();
  const [state, action, pending] = useActionState<FormState, FormData>(saveDeviceAction, null);
  const fe = state && !state.ok ? state.fieldErrors : undefined;
  const err = (f: string) => {
    const k = fe?.[f]?.[0];
    return k ? t(k) : undefined;
  };
  const v = state && !state.ok ? state.values : undefined;
  const formErr = state && !state.ok && !fe ? state.code : undefined;
  const active = devices.filter((d) => !d.archived_at);
  const archived = devices.filter((d) => d.archived_at);

  return (
    <div className="flex flex-col gap-5">
      {active.length === 0 ? (
        <div className="flex flex-col items-start gap-1 rounded-sm border border-dashed border-border-strong p-5">
          <p className="text-base font-medium">{t('devices.emptyTitle')}</p>
          <p className="text-sm text-muted">{t('devices.emptyLead')}</p>
        </div>
      ) : (
        <ul className="divide-y divide-border rounded-sm border border-border">
          {active.map((d) => (
            <li key={d.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-3">
              <Monitor aria-hidden size={16} className="text-muted" />
              <span className="num w-12 font-medium">{d.code}</span>
              <span className="min-w-40 flex-1">{d.name}</span>
              <span className="num text-sm text-muted">
                {t('devices.receiptExample', { prefix: `${branchCode}-${d.code}` })}
              </span>
              <span className="text-sm text-muted">
                {d.last_seen_at
                  ? t('devices.lastSeen', { at: format.relativeTime(new Date(d.last_seen_at)) })
                  : t('devices.neverSeen')}
              </span>
              {canManage ? (
                <form action={setDeviceArchivedAction}>
                  <input type="hidden" name="deviceId" value={d.id} />
                  <input type="hidden" name="branchId" value={branchId} />
                  <input type="hidden" name="slug" value={slug} />
                  <input type="hidden" name="archive" value="true" />
                  <button type="submit" className={buttonClass('ghost', 'sm')}>
                    {t('devices.archive')}
                  </button>
                </form>
              ) : null}
            </li>
          ))}
        </ul>
      )}

      {canManage ? (
        <form key={state?.ok ? state.at : 'device'} action={action} className="flex flex-col gap-3" noValidate>
          <input type="hidden" name="orgId" value={orgId} />
          <input type="hidden" name="slug" value={slug} />
          <input type="hidden" name="branchId" value={branchId} />
          <div className="grid gap-4 sm:grid-cols-[6rem_1fr_1fr_auto]">
            <FormField id="device-code" label={t('devices.code')} error={err('code')}>
              <Input
                id="device-code"
                name="code"
                defaultValue={v?.code ?? suggestedCode}
                maxLength={4}
                autoCapitalize="characters"
                className="num uppercase"
                aria-invalid={!!err('code')}
                aria-describedby={describedBy('device-code', err('code'))}
              />
            </FormField>
            <FormField id="device-name" label={t('devices.name')} error={err('name')}>
              <Input
                id="device-name"
                name="name"
                defaultValue={v?.name}
                placeholder={t('devices.namePlaceholder')}
                aria-invalid={!!err('name')}
                aria-describedby={describedBy('device-name', err('name'))}
              />
            </FormField>
            <FormField
              id="device-pos"
              label={t('devices.ebarimtPosNo')}
              optionalLabel={t('onboarding.optional')}
              error={err('ebarimtPosNo')}
            >
              <Input id="device-pos" name="ebarimtPosNo" defaultValue={v?.ebarimtPosNo} className="num" />
            </FormField>
            <div className="flex items-end">
              <Button type="submit" variant="secondary" disabled={pending}>
                {t('devices.add')}
              </Button>
            </div>
          </div>
          {formErr ? (
            <p className="text-sm text-danger" role="alert">
              {t(formErr)}
            </p>
          ) : state?.ok ? (
            <p className="flex items-center gap-1.5 text-sm text-success" aria-live="polite">
              <CircleCheck aria-hidden size={14} />
              {t('devices.added')}
            </p>
          ) : null}
        </form>
      ) : null}

      {archived.length > 0 ? (
        <details className="text-sm">
          <summary className="cursor-pointer text-muted">{t('devices.archived', { count: archived.length })}</summary>
          <ul className="mt-2 flex flex-col gap-1">
            {archived.map((d) => (
              <li key={d.id} className="flex items-center gap-3 text-muted">
                <span className="num w-12">{d.code}</span>
                <span className="flex-1">{d.name}</span>
                {canManage ? (
                  <form action={setDeviceArchivedAction}>
                    <input type="hidden" name="deviceId" value={d.id} />
                    <input type="hidden" name="branchId" value={branchId} />
                    <input type="hidden" name="slug" value={slug} />
                    <input type="hidden" name="archive" value="false" />
                    <button type="submit" className={buttonClass('ghost', 'sm')}>
                      {t('devices.restore')}
                    </button>
                  </form>
                ) : null}
              </li>
            ))}
          </ul>
        </details>
      ) : null}
    </div>
  );
}
