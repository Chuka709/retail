'use client';
import { useTranslations } from 'next-intl';
import { useActionState } from 'react';
import { describedBy } from '@/components/patterns/form-field';
import { Button, buttonClass } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { type FormState, saveRegionAction, setRegionArchivedAction } from '../server/actions';
import type { Region } from '../server/queries';

/** Бүс (сонголттой): салбаруудыг бүлэглэж, бүсийн менежерт тухайн бүсийн эрх өгөхөд хэрэглэнэ. */
export function RegionManager({
  orgId,
  slug,
  regions,
  counts,
}: {
  orgId: string;
  slug: string;
  regions: Region[];
  counts: Record<string, number>;
}) {
  const t = useTranslations();
  const [state, action, pending] = useActionState<FormState, FormData>(saveRegionAction, null);
  const nameErr = state && !state.ok ? (state.fieldErrors?.name?.[0] ?? state.code) : undefined;

  return (
    <div className="flex flex-col gap-4">
      {regions.length === 0 ? (
        <p className="text-sm text-muted">{t('regions.empty')}</p>
      ) : (
        <ul className="flex flex-col divide-y divide-border">
          {regions.map((r) => (
            <li
              key={r.id}
              className={r.archived_at ? 'flex items-center gap-3 py-2 text-muted' : 'flex items-center gap-3 py-2'}
            >
              <span className="flex-1 text-sm font-medium">{r.name}</span>
              <span className="num text-sm text-muted">{t('regions.branchCount', { count: counts[r.id] ?? 0 })}</span>
              <form action={setRegionArchivedAction}>
                <input type="hidden" name="regionId" value={r.id} />
                <input type="hidden" name="slug" value={slug} />
                <input type="hidden" name="archive" value={r.archived_at ? 'false' : 'true'} />
                <button type="submit" className={buttonClass('ghost', 'sm')}>
                  {r.archived_at ? t('regions.restore') : t('regions.archive')}
                </button>
              </form>
            </li>
          ))}
        </ul>
      )}
      <form key={state?.ok ? state.at : 'region'} action={action} className="flex items-start gap-2" noValidate>
        <input type="hidden" name="orgId" value={orgId} />
        <input type="hidden" name="slug" value={slug} />
        <div className="flex flex-1 flex-col gap-1">
          <Input
            id="region-name"
            name="name"
            aria-label={t('regions.name')}
            placeholder={t('regions.namePlaceholder')}
            className="h-9"
            defaultValue={state && !state.ok ? state.values?.name : undefined}
            aria-invalid={!!nameErr}
            aria-describedby={describedBy('region-name', nameErr)}
          />
          {nameErr ? (
            <p id="region-name-error" className="text-sm text-danger" role="alert">
              {t(nameErr)}
            </p>
          ) : null}
        </div>
        <Button type="submit" size="sm" variant="secondary" disabled={pending}>
          {t('regions.add')}
        </Button>
      </form>
    </div>
  );
}
