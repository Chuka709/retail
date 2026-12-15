'use client';
import { CircleCheck } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useActionState } from 'react';
import { describedBy, FormField } from '@/components/patterns/form-field';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { ADMIN_PERMISSIONS, MODULE_ORDER } from '../permissions';
import { type FormState, saveRoleAction } from '../server/actions';
import type { Permission, RoleRow } from '../server/queries';

/**
 * Үүргийн нэр + зөвшөөрлүүд модулиар бүлэглэсэн. Зөвхөн байгууллагын түвшний roles.manage эзэмшигч засна.
 * Админ эрхийг (PIN дансанд олгогдохгүй) тусгайлан тэмдэглэнэ.
 */
export function RoleEditor({
  orgId,
  slug,
  role,
  permissions,
  canEdit,
}: {
  orgId: string;
  slug: string;
  role?: RoleRow | undefined;
  permissions: Permission[];
  canEdit: boolean;
}) {
  const t = useTranslations();
  const [state, action, pending] = useActionState<FormState, FormData>(saveRoleAction, null);
  const fe = state && !state.ok ? state.fieldErrors : undefined;
  const nameErr = fe?.name?.[0] ? t(fe.name[0]) : undefined;
  const permErr = fe?.permissions?.[0] ? t(fe.permissions[0]) : undefined;
  const formErr = state && !state.ok && !fe ? state.code : undefined;
  const current = new Set(role?.permissions ?? []);
  const modules = MODULE_ORDER.map((m) => ({ module: m, items: permissions.filter((p) => p.module === m) })).filter(
    (g) => g.items.length > 0,
  );

  return (
    <form action={action} className="flex flex-col gap-6" noValidate>
      <input type="hidden" name="orgId" value={orgId} />
      <input type="hidden" name="slug" value={slug} />
      <input type="hidden" name="roleId" value={role?.id ?? ''} />
      <div className="max-w-md">
        <FormField id="role-name" label={t('access.roleName')} error={nameErr}>
          <Input
            id="role-name"
            name="name"
            defaultValue={state && !state.ok ? state.values?.name : role?.name}
            placeholder={t('access.roleNamePlaceholder')}
            disabled={!canEdit}
            aria-invalid={!!nameErr}
            aria-describedby={describedBy('role-name', nameErr)}
          />
        </FormField>
      </div>

      <fieldset
        className="flex flex-col gap-5"
        disabled={!canEdit}
        aria-describedby={permErr ? 'perm-error' : undefined}
      >
        <legend className="mb-1 text-sm font-medium">{t('access.permissions')}</legend>
        {permErr ? (
          <p id="perm-error" className="text-sm text-danger" role="alert">
            {permErr}
          </p>
        ) : null}
        {modules.map((g) => (
          <div key={g.module} className="flex flex-col gap-1">
            <h3 className="text-sm font-semibold text-muted">{t(`access.modules.${g.module}`)}</h3>
            <ul className="grid gap-x-6 sm:grid-cols-2">
              {g.items.map((p) => {
                const id = `perm-${p.code.replaceAll('.', '-')}`;
                return (
                  <li key={p.code}>
                    <label
                      htmlFor={id}
                      className="flex cursor-pointer items-start gap-3 rounded-sm px-2 py-2 hover:bg-surface-sunken"
                    >
                      <input
                        id={id}
                        type="checkbox"
                        name="permissions"
                        value={p.code}
                        defaultChecked={current.has(p.code)}
                        className="mt-0.5 size-4 accent-primary"
                      />
                      <span className="flex flex-col">
                        <span className="text-sm">{p.description}</span>
                        {ADMIN_PERMISSIONS.includes(p.code) ? (
                          <span className="text-sm text-muted">{t('access.adminOnly')}</span>
                        ) : null}
                      </span>
                    </label>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </fieldset>

      {canEdit ? (
        <div className="flex flex-wrap items-center gap-3">
          <Button type="submit" disabled={pending}>
            {role ? t('access.saveRole') : t('access.createRole')}
          </Button>
          {formErr ? (
            <p className="text-sm text-danger" role="alert">
              {t(formErr)}
            </p>
          ) : state?.ok ? (
            <p className="flex items-center gap-1.5 text-sm text-success" aria-live="polite">
              <CircleCheck aria-hidden size={14} />
              {t('access.roleSaved')}
            </p>
          ) : null}
        </div>
      ) : null}
    </form>
  );
}
