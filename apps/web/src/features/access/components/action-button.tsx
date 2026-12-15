'use client';
import { useTranslations } from 'next-intl';
import { useActionState } from 'react';
import { buttonClass } from '@/components/ui/button';
import type { FormState } from '../server/actions';

/** Нэг товчтой үйлдэл (эрх цуцлах, үүрэг архивлах): DB-ийн алдааг (жишээ нь «сүүлийн админ») хажууд нь харуулна. */
export function ActionButton({
  action,
  fields,
  label,
  confirm,
  variant = 'ghost',
}: {
  action: (prev: FormState, form: FormData) => Promise<FormState>;
  fields: Record<string, string>;
  label: string;
  confirm?: string | undefined;
  variant?: 'ghost' | 'danger' | 'secondary';
}) {
  const t = useTranslations();
  const [state, run, pending] = useActionState<FormState, FormData>(action, null);
  const err = state && !state.ok ? state.code : undefined;
  return (
    <form
      action={run}
      className="flex flex-col items-end gap-1"
      onSubmit={(e) => {
        if (confirm && !window.confirm(confirm)) e.preventDefault();
      }}
    >
      {Object.entries(fields).map(([k, v]) => (
        <input key={k} type="hidden" name={k} value={v} />
      ))}
      <button type="submit" className={buttonClass(variant, 'sm')} disabled={pending}>
        {label}
      </button>
      {err ? (
        <p className="max-w-64 text-right text-sm text-danger" role="alert">
          {t(err)}
        </p>
      ) : null}
    </form>
  );
}
