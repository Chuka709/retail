'use client';
import { BRANCH_KINDS, BRANCH_STATUSES } from '@retail/shared/schemas/branch';
import { CircleCheck } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useActionState } from 'react';
import { describedBy, FormField } from '@/components/patterns/form-field';
import { Button } from '@/components/ui/button';
import { Input, Select } from '@/components/ui/input';
import { type FormState, saveBranchAction } from '../server/actions';
import type { BranchRow, Region } from '../server/queries';
import { LocationPicker } from './location-picker';

/** Салбар нэмэх, засах. Шинэ бол хадгалсны дараа салбарын хуудас руу шилжинэ. */
export function BranchForm({
  orgId,
  slug,
  branch,
  regions,
  suggestedCode,
}: {
  orgId: string;
  slug: string;
  branch?: BranchRow | undefined;
  regions: Region[];
  suggestedCode?: string | undefined;
}) {
  const t = useTranslations();
  const [state, action, pending] = useActionState<FormState, FormData>(saveBranchAction, null);
  const fe = state && !state.ok ? state.fieldErrors : undefined;
  const err = (f: string) => {
    const k = fe?.[f]?.[0];
    return k ? t(k) : undefined;
  };
  const v = state && !state.ok ? state.values : undefined;
  const val = (k: string, initial: string | null | undefined) => v?.[k] ?? initial ?? '';
  const formErr = state && !state.ok && !fe ? state.code : undefined;
  const saved = state?.ok;
  const optional = t('onboarding.optional');
  const activeRegions = regions.filter((r) => !r.archived_at || r.id === branch?.region_id);

  const text = (name: string, label: string, initial: string | null | undefined, props: object = {}) => (
    <FormField id={name} label={label} optionalLabel={optional} error={err(name)}>
      <Input
        id={name}
        name={name}
        defaultValue={val(name, initial)}
        aria-invalid={!!err(name)}
        aria-describedby={describedBy(name, err(name))}
        {...props}
      />
    </FormField>
  );

  return (
    <form key={state?.at ?? 'branch'} action={action} className="flex flex-col gap-8" noValidate>
      <input type="hidden" name="orgId" value={orgId} />
      <input type="hidden" name="slug" value={slug} />
      {branch ? <input type="hidden" name="branchId" value={branch.id} /> : null}

      <section className="grid gap-5 sm:grid-cols-[8rem_1fr]">
        <FormField id="code" label={t('branches.code')} error={err('code')}>
          <Input
            id="code"
            name="code"
            defaultValue={val('code', branch?.code ?? suggestedCode)}
            maxLength={6}
            autoCapitalize="characters"
            autoComplete="off"
            spellCheck={false}
            className="num uppercase"
            required
            aria-invalid={!!err('code')}
            aria-describedby={describedBy('code', err('code'))}
          />
        </FormField>
        <FormField id="name" label={t('branches.name')} error={err('name')}>
          <Input
            id="name"
            name="name"
            defaultValue={val('name', branch?.name)}
            placeholder={t('branches.namePlaceholder')}
            required
            aria-invalid={!!err('name')}
            aria-describedby={describedBy('name', err('name'))}
          />
        </FormField>
        <p className="-mt-3 text-sm text-muted sm:col-span-2">{t('branches.codeHint')}</p>
      </section>

      <section className="grid gap-5 sm:grid-cols-3">
        <FormField id="kind" label={t('branches.kind')}>
          <Select id="kind" name="kind" defaultValue={val('kind', branch?.kind ?? 'store')}>
            {BRANCH_KINDS.map((k) => (
              <option key={k} value={k}>
                {t(`branches.kinds.${k}`)}
              </option>
            ))}
          </Select>
        </FormField>
        <FormField id="regionId" label={t('branches.region')} optionalLabel={optional}>
          <Select id="regionId" name="regionId" defaultValue={val('regionId', branch?.region_id)}>
            <option value="">{t('branches.noRegion')}</option>
            {activeRegions.map((r) => (
              <option key={r.id} value={r.id}>
                {r.name}
              </option>
            ))}
          </Select>
        </FormField>
        <FormField id="status" label={t('branches.status')}>
          <Select
            id="status"
            name="status"
            defaultValue={val('status', branch?.status === 'temporarily_closed' ? 'temporarily_closed' : 'active')}
          >
            {BRANCH_STATUSES.map((s) => (
              <option key={s} value={s}>
                {t(`branches.statuses.${s}`)}
              </option>
            ))}
          </Select>
        </FormField>
      </section>

      <section className="flex flex-col gap-5">
        <h2 className="text-base font-semibold">{t('branches.address')}</h2>
        <div className="grid gap-5 sm:grid-cols-3">
          {text('province', t('onboarding.contacts.province'), branch?.province)}
          {text('district', t('onboarding.contacts.district'), branch?.district)}
          {text('khoroo', t('onboarding.contacts.khoroo'), branch?.khoroo)}
        </div>
        <div className="grid gap-5 sm:grid-cols-[2fr_1fr]">
          {text('addressLine', t('onboarding.contacts.line'), branch?.address_line)}
          {text('phone', t('branches.phone'), branch?.phone?.replace(/^\+976/, ''), {
            inputMode: 'tel',
            maxLength: 8,
            className: 'num',
            placeholder: '99112233',
          })}
        </div>
      </section>

      <LocationPicker
        initialLat={val('lat', branch?.lat?.toString())}
        initialLng={val('lng', branch?.lng?.toString())}
        latError={err('lat')}
        lngError={err('lng')}
      />

      <div className="flex flex-wrap items-center gap-3 border-t border-border pt-5">
        <Button type="submit" disabled={pending}>
          {branch ? t('branches.save') : t('branches.create')}
        </Button>
        {formErr ? (
          <p className="text-sm text-danger" role="alert">
            {t(formErr)}
          </p>
        ) : null}
        {saved ? (
          <p className="flex items-center gap-1.5 text-sm text-success" aria-live="polite">
            <CircleCheck aria-hidden size={14} />
            {t('branches.saved')}
          </p>
        ) : null}
      </div>
    </form>
  );
}
