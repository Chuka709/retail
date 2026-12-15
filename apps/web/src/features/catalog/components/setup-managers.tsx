'use client';
import { useTranslations } from 'next-intl';
import { useActionState, useMemo } from 'react';
import { describedBy } from '@/components/patterns/form-field';
import { Button, buttonClass } from '@/components/ui/button';
import { Input, Select } from '@/components/ui/input';
import { cn } from '@/lib/cn';
import { flattenTree } from '../lib/tree';
import {
  type FormState,
  saveBrandAction,
  saveCategoryAction,
  saveUnitAction,
  setBrandArchivedAction,
  setCategoryArchivedAction,
} from '../server/actions';
import type { Brand, Category, Unit } from '../server/queries';

const INDENT = ['', 'ps-5', 'ps-10', 'ps-15'];

type Action = (prev: FormState, form: FormData) => Promise<FormState>;

/** Архивлах / сэргээх товч: DB-ийн алдааг (жишээ нь ижил нэртэй идэвхтэй ангилал) хажууд нь харуулна. */
function ArchiveToggle({
  action,
  fields,
  archived,
}: {
  action: Action;
  fields: Record<string, string>;
  archived: boolean;
}) {
  const t = useTranslations();
  const [state, run, pending] = useActionState<FormState, FormData>(action, null);
  const err = state && !state.ok ? state.code : undefined;
  return (
    <form action={run} className="flex flex-col items-end gap-1">
      {Object.entries(fields).map(([k, v]) => (
        <input key={k} type="hidden" name={k} value={v} />
      ))}
      <input type="hidden" name="archive" value={archived ? 'false' : 'true'} />
      <button type="submit" className={buttonClass('ghost', 'sm')} disabled={pending}>
        {archived ? t('catalog.restore') : t('catalog.archive')}
      </button>
      {err ? (
        <p className="max-w-56 text-right text-sm text-danger" role="alert">
          {t(err)}
        </p>
      ) : null}
    </form>
  );
}

function fieldErr(state: FormState, f: string) {
  return state && !state.ok ? (state.fieldErrors?.[f]?.[0] ?? (f === 'name' ? state.code : undefined)) : undefined;
}

export function CategoryManager({ orgId, slug, categories }: { orgId: string; slug: string; categories: Category[] }) {
  const t = useTranslations();
  const [state, action, pending] = useActionState<FormState, FormData>(saveCategoryAction, null);
  const flat = useMemo(() => flattenTree(categories), [categories]);
  // Шинэ ангилал 4-өөс гүн болохгүй (DB ч шалгана): 4-р түвшний ангиллыг эцэг болгож санал болгохгүй.
  const parents = flat.filter((c) => !c.archived_at && c.depth < 3);
  const nameErr = fieldErr(state, 'name');
  const v = state && !state.ok ? state.values : undefined;

  return (
    <div className="flex flex-col gap-4">
      {flat.length === 0 ? (
        <p className="text-sm text-muted">{t('catalog.setup.noCategories')}</p>
      ) : (
        <ul className="flex flex-col divide-y divide-border">
          {flat.map((c) => (
            <li key={c.id} className={cn('flex items-center gap-3 py-2', c.archived_at && 'text-muted')}>
              <span className={cn('flex-1 text-sm', INDENT[c.depth] ?? 'ps-15')}>
                <span className={c.depth === 0 ? 'font-medium' : undefined}>{c.name}</span>
              </span>
              <ArchiveToggle
                action={setCategoryArchivedAction}
                fields={{ categoryId: c.id, slug }}
                archived={!!c.archived_at}
              />
            </li>
          ))}
        </ul>
      )}
      <form
        key={state?.ok ? state.at : 'category'}
        action={action}
        className="flex flex-col gap-2 sm:flex-row sm:items-start"
        noValidate
      >
        <input type="hidden" name="orgId" value={orgId} />
        <input type="hidden" name="slug" value={slug} />
        <div className="flex flex-1 flex-col gap-1">
          <Input
            id="category-name"
            name="name"
            aria-label={t('catalog.setup.categoryName')}
            placeholder={t('catalog.setup.categoryPlaceholder')}
            className="h-9"
            maxLength={60}
            defaultValue={v?.name}
            aria-invalid={!!nameErr}
            aria-describedby={describedBy('category-name', nameErr)}
          />
          {nameErr ? (
            <p id="category-name-error" className="text-sm text-danger" role="alert">
              {t(nameErr)}
            </p>
          ) : null}
        </div>
        <Select
          name="parentId"
          aria-label={t('catalog.setup.parent')}
          defaultValue={v?.parentId ?? ''}
          className="h-9 sm:w-48"
        >
          <option value="">{t('catalog.setup.topLevel')}</option>
          {parents.map((c) => (
            <option key={c.id} value={c.id}>
              {c.path}
            </option>
          ))}
        </Select>
        <Button type="submit" size="sm" variant="secondary" disabled={pending}>
          {t('catalog.setup.add')}
        </Button>
      </form>
    </div>
  );
}

export function BrandManager({ orgId, slug, brands }: { orgId: string; slug: string; brands: Brand[] }) {
  const t = useTranslations();
  const [state, action, pending] = useActionState<FormState, FormData>(saveBrandAction, null);
  const nameErr = fieldErr(state, 'name');
  return (
    <div className="flex flex-col gap-4">
      {brands.length === 0 ? (
        <p className="text-sm text-muted">{t('catalog.setup.noBrands')}</p>
      ) : (
        <ul className="flex flex-col divide-y divide-border">
          {brands.map((b) => (
            <li key={b.id} className={cn('flex items-center gap-3 py-2', b.archived_at && 'text-muted')}>
              <span className="flex-1 text-sm font-medium">{b.name}</span>
              <ArchiveToggle
                action={setBrandArchivedAction}
                fields={{ brandId: b.id, slug }}
                archived={!!b.archived_at}
              />
            </li>
          ))}
        </ul>
      )}
      <form key={state?.ok ? state.at : 'brand'} action={action} className="flex items-start gap-2" noValidate>
        <input type="hidden" name="orgId" value={orgId} />
        <input type="hidden" name="slug" value={slug} />
        <div className="flex flex-1 flex-col gap-1">
          <Input
            id="brand-name"
            name="name"
            aria-label={t('catalog.setup.brandName')}
            placeholder={t('catalog.setup.brandPlaceholder')}
            className="h-9"
            maxLength={60}
            defaultValue={state && !state.ok ? state.values?.name : undefined}
            aria-invalid={!!nameErr}
            aria-describedby={describedBy('brand-name', nameErr)}
          />
          {nameErr ? (
            <p id="brand-name-error" className="text-sm text-danger" role="alert">
              {t(nameErr)}
            </p>
          ) : null}
        </div>
        <Button type="submit" size="sm" variant="secondary" disabled={pending}>
          {t('catalog.setup.add')}
        </Button>
      </form>
    </div>
  );
}

export function UnitManager({ orgId, slug, units }: { orgId: string; slug: string; units: Unit[] }) {
  const t = useTranslations();
  const [state, action, pending] = useActionState<FormState, FormData>(saveUnitAction, null);
  const v = state && !state.ok ? state.values : undefined;
  const codeErr = fieldErr(state, 'code');
  const nameErr = fieldErr(state, 'name');
  const errText = codeErr ?? nameErr;
  return (
    <div className="flex flex-col gap-4">
      <ul className="flex flex-col divide-y divide-border">
        {units.map((u) => (
          <li key={u.id} className="flex items-center gap-3 py-2 text-sm">
            <span className="num w-16 font-medium">{u.code}</span>
            <span className="flex-1">{u.name}</span>
            {u.allows_fraction ? <span className="text-muted">{t('catalog.setup.fractional')}</span> : null}
          </li>
        ))}
      </ul>
      <form key={state?.ok ? state.at : 'unit'} action={action} className="flex flex-col gap-2" noValidate>
        <input type="hidden" name="orgId" value={orgId} />
        <input type="hidden" name="slug" value={slug} />
        <div className="flex items-start gap-2">
          <Input
            name="code"
            aria-label={t('catalog.setup.unitCode')}
            placeholder={t('catalog.setup.unitCodePlaceholder')}
            className="h-9 w-24"
            maxLength={12}
            defaultValue={v?.code}
            aria-invalid={!!codeErr}
          />
          <Input
            name="name"
            aria-label={t('catalog.setup.unitName')}
            placeholder={t('catalog.setup.unitNamePlaceholder')}
            className="h-9 flex-1"
            maxLength={40}
            defaultValue={v?.name}
            aria-invalid={!!nameErr}
          />
          <Button type="submit" size="sm" variant="secondary" disabled={pending}>
            {t('catalog.setup.add')}
          </Button>
        </div>
        <label className="flex w-fit items-center gap-2 text-sm text-muted">
          <input
            type="checkbox"
            name="allowsFraction"
            defaultChecked={v?.allowsFraction === 'on'}
            className="size-4 accent-primary"
          />
          {t('catalog.setup.allowsFraction')}
        </label>
        {errText ? (
          <p className="text-sm text-danger" role="alert">
            {t(errText)}
          </p>
        ) : null}
      </form>
    </div>
  );
}
