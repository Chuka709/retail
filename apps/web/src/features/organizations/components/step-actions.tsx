'use client';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { useFormStatus } from 'react-dom';
import { Button, buttonClass } from '@/components/ui/button';

/** Маягтын доод мөр: Буцах (холбоос) / Хадгалаад үргэлжлүүлэх. */
export function StepActions({ backHref, finish = false }: { backHref?: string | undefined; finish?: boolean }) {
  const t = useTranslations('onboarding');
  const { pending } = useFormStatus();
  return (
    <div className="flex items-center justify-between gap-3 border-t border-border pt-5">
      {backHref ? (
        <Link href={backHref} className={buttonClass('secondary')}>
          {t('back')}
        </Link>
      ) : (
        <span />
      )}
      <Button type="submit" disabled={pending} aria-busy={pending}>
        {pending ? t('saving') : finish ? t('finish') : t('next')}
      </Button>
    </div>
  );
}

export function FormError({ code }: { code: string | undefined }) {
  const t = useTranslations();
  if (!code || code === 'validation') return null;
  return (
    <p role="alert" className="rounded-sm border border-danger bg-danger-bg px-3 py-2 text-sm text-danger">
      {t(code)}
    </p>
  );
}
