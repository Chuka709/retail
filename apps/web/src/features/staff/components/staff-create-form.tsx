'use client';
import { CircleCheck } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useActionState } from 'react';
import { describedBy, FormField } from '@/components/patterns/form-field';
import { Button } from '@/components/ui/button';
import { Input, Select } from '@/components/ui/input';
import { createStaffAction, type StaffState } from '../server/actions';

/** Админ ажилтан нэмнэ: нэр, нэвтрэх нэр, PIN, үүрэг, салбар. PIN-ийг ажилтанд биечлэн хэлнэ. */
export function StaffCreateForm({
  orgId,
  slug,
  branches,
}: {
  orgId: string;
  slug: string;
  branches: { id: string; name: string }[];
}) {
  const t = useTranslations();
  const [state, action, pending] = useActionState<StaffState, FormData>(createStaffAction, null);
  const fe = state && !state.ok ? state.fieldErrors : undefined;
  const err = (f: string) => {
    const k = fe?.[f]?.[0];
    return k ? t(k) : undefined;
  };
  const v = state && !state.ok ? state.values : undefined;
  const formErr = state && !state.ok && !fe ? state.code : undefined;
  const created = state?.ok ? state.data.username : undefined;

  return (
    <form key={created ? state?.at : 'form'} action={action} className="grid gap-4 sm:grid-cols-2" noValidate>
      <input type="hidden" name="orgId" value={orgId} />
      <input type="hidden" name="slug" value={slug} />
      <FormField id="displayName" label={t('staff.displayName')} error={err('displayName')}>
        <Input
          id="displayName"
          name="displayName"
          defaultValue={v?.displayName}
          autoComplete="off"
          required
          aria-invalid={!!err('displayName')}
          aria-describedby={describedBy('displayName', err('displayName'))}
        />
      </FormField>
      <FormField id="username" label={t('staff.username')} hint={t('staff.usernameHint')} error={err('username')}>
        <Input
          id="username"
          name="username"
          defaultValue={v?.username}
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          required
          aria-invalid={!!err('username')}
          aria-describedby={describedBy('username', err('username'))}
        />
      </FormField>
      <FormField id="pin" label={t('staff.pin')} hint={t('staff.pinHint')} error={err('pin')}>
        <Input
          id="pin"
          name="pin"
          inputMode="numeric"
          autoComplete="off"
          pattern="[0-9]{4,6}"
          maxLength={6}
          required
          className="num tracking-widest"
          aria-invalid={!!err('pin')}
          aria-describedby={describedBy('pin', err('pin'))}
        />
      </FormField>
      <FormField id="role" label={t('staff.role')} error={err('role')}>
        <Select id="role" name="role" defaultValue={v?.role ?? 'cashier'}>
          <option value="cashier">{t('staff.roles.cashier')}</option>
          <option value="branch_manager">{t('staff.roles.branch_manager')}</option>
        </Select>
      </FormField>
      <FormField id="branchId" label={t('staff.branch')} error={err('branchId')}>
        <Select id="branchId" name="branchId" defaultValue={v?.branchId ?? branches[0]?.id ?? ''}>
          <option value="">{t('staff.allBranches')}</option>
          {branches.map((b) => (
            <option key={b.id} value={b.id}>
              {b.name}
            </option>
          ))}
        </Select>
      </FormField>
      <div className="flex flex-col justify-end gap-2 sm:col-span-2">
        {formErr ? (
          <p className="text-sm text-danger" role="alert">
            {t(formErr)}
          </p>
        ) : null}
        {created ? (
          <p className="flex items-center gap-1.5 text-sm text-success" aria-live="polite">
            <CircleCheck aria-hidden size={14} />
            {t('staff.created', { username: created })}
          </p>
        ) : null}
        <Button type="submit" disabled={pending} className="self-start">
          {t('staff.add')}
        </Button>
      </div>
    </form>
  );
}
