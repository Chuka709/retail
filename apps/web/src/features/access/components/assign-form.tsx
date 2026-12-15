'use client';
import { CircleCheck } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useActionState, useState } from 'react';
import { describedBy, FormField } from '@/components/patterns/form-field';
import { Button } from '@/components/ui/button';
import { Input, Select } from '@/components/ui/input';
import { cn } from '@/lib/cn';
import { assignRoleAction, type FormState } from '../server/actions';

type Option = { id: string; name: string };
type Scope = 'org' | 'region' | 'branch';

/**
 * Эрх олгох: үүрэг + хамрах хүрээ (байгууллага | бүс | салбар) + сонголттой дуусах өдөр (түр эрх).
 * Салбарын түвшинд л хүн удирддаг хэрэглэгчид зөвхөн «Салбар» сонголт харагдана.
 */
export function AssignForm({
  orgId,
  slug,
  membershipId,
  roles,
  regions,
  branches,
  scopes,
  today,
}: {
  orgId: string;
  slug: string;
  membershipId: string;
  roles: (Option & { locked: boolean })[];
  regions: Option[];
  branches: (Option & { code: string })[];
  scopes: Scope[];
  today: string;
}) {
  const t = useTranslations();
  const [state, action, pending] = useActionState<FormState, FormData>(assignRoleAction, null);
  const v = state && !state.ok ? state.values : undefined;
  const [scope, setScope] = useState<Scope>((v?.scope as Scope | undefined) ?? scopes[0] ?? 'branch');
  const fe = state && !state.ok ? state.fieldErrors : undefined;
  const err = (f: string) => {
    const k = fe?.[f]?.[0];
    return k ? t(k) : undefined;
  };
  const formErr = state && !state.ok && !fe ? state.code : undefined;
  const optional = t('onboarding.optional');

  return (
    <form key={state?.ok ? state.at : 'assign'} action={action} className="flex flex-col gap-5" noValidate>
      <input type="hidden" name="orgId" value={orgId} />
      <input type="hidden" name="slug" value={slug} />
      <input type="hidden" name="membershipId" value={membershipId} />

      <FormField id="assign-role" label={t('access.role')} error={err('roleId')}>
        <Select
          id="assign-role"
          name="roleId"
          defaultValue={v?.roleId ?? ''}
          aria-invalid={!!err('roleId')}
          aria-describedby={describedBy('assign-role', err('roleId'))}
        >
          <option value="" disabled>
            {t('access.pickRole')}
          </option>
          {roles.map((r) => (
            <option key={r.id} value={r.id} disabled={r.locked}>
              {r.locked ? t('access.roleLocked', { name: r.name }) : r.name}
            </option>
          ))}
        </Select>
      </FormField>

      {scopes.length > 1 ? (
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-1.5 text-sm font-medium">{t('access.scope')}</legend>
          <div className="flex flex-wrap gap-2">
            {scopes.map((s) => (
              <label
                key={s}
                className={cn(
                  'flex h-9 cursor-pointer items-center gap-2 rounded-sm border px-3 text-sm',
                  scope === s ? 'border-primary bg-primary-soft text-primary-soft-fg' : 'border-border',
                )}
              >
                <input
                  type="radio"
                  name="scope"
                  value={s}
                  checked={scope === s}
                  onChange={() => setScope(s)}
                  className="accent-primary"
                />
                {t(`access.scopes.${s}`)}
              </label>
            ))}
          </div>
          <p className="text-sm text-muted">{t(`access.scopeHint.${scope}`)}</p>
        </fieldset>
      ) : (
        <input type="hidden" name="scope" value={scope} />
      )}

      {scope === 'region' ? (
        <FormField id="assign-region" label={t('access.scopes.region')} error={err('regionId')}>
          <Select
            id="assign-region"
            name="regionId"
            defaultValue={v?.regionId ?? ''}
            aria-invalid={!!err('regionId')}
            aria-describedby={describedBy('assign-region', err('regionId'))}
          >
            <option value="" disabled>
              {regions.length === 0 ? t('access.noRegions') : t('access.pickRegion')}
            </option>
            {regions.map((r) => (
              <option key={r.id} value={r.id}>
                {r.name}
              </option>
            ))}
          </Select>
        </FormField>
      ) : null}

      {scope === 'branch' ? (
        <FormField id="assign-branch" label={t('access.scopes.branch')} error={err('branchId')}>
          <Select
            id="assign-branch"
            name="branchId"
            defaultValue={v?.branchId ?? ''}
            aria-invalid={!!err('branchId')}
            aria-describedby={describedBy('assign-branch', err('branchId'))}
          >
            <option value="" disabled>
              {branches.length === 0 ? t('access.noBranches') : t('access.pickBranch')}
            </option>
            {branches.map((b) => (
              <option key={b.id} value={b.id}>
                {b.code} · {b.name}
              </option>
            ))}
          </Select>
        </FormField>
      ) : null}

      <div className="max-w-56">
        <FormField
          id="assign-until"
          label={t('access.until')}
          optionalLabel={optional}
          hint={t('access.untilHint')}
          error={err('until')}
        >
          <Input
            id="assign-until"
            name="until"
            type="date"
            min={today}
            defaultValue={v?.until}
            className="num"
            aria-invalid={!!err('until')}
            aria-describedby={describedBy('assign-until', err('until'))}
          />
        </FormField>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" disabled={pending}>
          {t('access.grant')}
        </Button>
        {formErr ? (
          <p className="text-sm text-danger" role="alert">
            {t(formErr)}
          </p>
        ) : state?.ok ? (
          <p className="flex items-center gap-1.5 text-sm text-success" aria-live="polite">
            <CircleCheck aria-hidden size={14} />
            {t('access.granted')}
          </p>
        ) : null}
      </div>
    </form>
  );
}
