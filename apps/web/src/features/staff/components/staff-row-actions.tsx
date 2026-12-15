'use client';
import { useTranslations } from 'next-intl';
import { useActionState, useState } from 'react';
import { Button, buttonClass } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { resetPinAction, type StaffState, setStaffActiveAction } from '../server/actions';

/** Мөр бүрийн үйлдэл: PIN солих (түгжээ ч арилна), идэвхгүй/идэвхтэй болгох. */
export function StaffRowActions({ id, slug, active }: { id: string; slug: string; active: boolean }) {
  const t = useTranslations();
  const [open, setOpen] = useState(false);
  const [state, action, pending] = useActionState<StaffState, FormData>(resetPinAction, null);
  const pinErr = state && !state.ok ? (state.fieldErrors?.pin?.[0] ?? state.code) : undefined;
  const done = state?.ok;

  return (
    <div className="flex flex-col items-end gap-2">
      <div className="flex gap-1">
        <Button size="sm" variant="ghost" onClick={() => setOpen((o) => !o)} aria-expanded={open}>
          {t('staff.resetPin')}
        </Button>
        <form action={setStaffActiveAction}>
          <input type="hidden" name="membershipId" value={id} />
          <input type="hidden" name="slug" value={slug} />
          <input type="hidden" name="active" value={active ? 'false' : 'true'} />
          <button type="submit" className={buttonClass('ghost', 'sm')}>
            {active ? t('staff.disable') : t('staff.enable')}
          </button>
        </form>
      </div>
      {open ? (
        <form key={done ? state?.at : 'pin'} action={action} className="flex items-start gap-2" noValidate>
          <input type="hidden" name="membershipId" value={id} />
          <input type="hidden" name="slug" value={slug} />
          <div className="flex flex-col gap-1">
            <Input
              name="pin"
              aria-label={t('staff.newPin')}
              placeholder={t('staff.newPin')}
              inputMode="numeric"
              autoComplete="off"
              maxLength={6}
              className="num h-9 w-32 tracking-widest"
              aria-invalid={!!pinErr}
            />
            {pinErr ? (
              <span className="text-sm text-danger" role="alert">
                {t(pinErr)}
              </span>
            ) : done ? (
              <span className="text-sm text-success" aria-live="polite">
                {t('staff.pinSaved')}
              </span>
            ) : null}
          </div>
          <Button type="submit" size="sm" variant="secondary" disabled={pending}>
            {t('staff.save')}
          </Button>
        </form>
      ) : null}
    </div>
  );
}
