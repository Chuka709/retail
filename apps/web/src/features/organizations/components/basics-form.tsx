'use client';
import { INDUSTRIES } from '@retail/shared/schemas/organization';
import { isValidSlug, slugify } from '@retail/shared/slug';
import { useTranslations } from 'next-intl';
import { useEffect, useState } from 'react';
import { describedBy, FormField } from '@/components/patterns/form-field';
import { Input, Select, Textarea } from '@/components/ui/input';
import { checkSlugAction, saveBasicsAction } from '../server/actions';
import { FormError, StepActions } from './step-actions';
import { useStepForm } from './use-step-form';

export type BasicsInitial = {
  id: string;
  slug: string;
  display_name: string;
  industry: string;
  description: string | null;
  founded_year: number | null;
} | null;

type SlugCheck = 'idle' | 'checking' | 'free' | 'taken';

export function BasicsForm({ initial }: { initial: BasicsInitial }) {
  const t = useTranslations('onboarding');
  const { formAction, fieldError, value, formCode, formKey } = useStepForm(saveBasicsAction);
  const locked = initial !== null;

  const [name, setName] = useState(() => value('displayName', initial?.display_name));
  const [slugTouched, setSlugTouched] = useState(locked || !!value('slug'));
  const [slugInput, setSlugInput] = useState(() => value('slug', initial?.slug));
  const slug = slugTouched ? slugInput : slugify(name);
  const [check, setCheck] = useState<{ slug: string; state: SlugCheck }>({ slug: '', state: 'idle' });

  // Бичиж дуусахыг 400 мс хүлээгээд серверээс шалгана (зөвхөн шинэ байгууллагад).
  useEffect(() => {
    if (locked || !isValidSlug(slug)) return;
    let cancelled = false;
    const timer = setTimeout(async () => {
      setCheck({ slug, state: 'checking' });
      const free = await checkSlugAction(slug);
      if (!cancelled) setCheck({ slug, state: free ? 'free' : 'taken' });
    }, 400);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [slug, locked]);

  const slugState = check.slug === slug ? check.state : 'idle';
  const slugError = fieldError('slug') ?? (slugState === 'taken' ? t('basics.slugTaken', { slug }) : undefined);
  const slugHint = locked
    ? t('basics.slugLocked')
    : slugState === 'free'
      ? t('basics.slugAvailable', { slug })
      : t('basics.slugHint', { slug: slug || '…' });

  const nameErr = fieldError('displayName');
  const industryErr = fieldError('industry');
  const descErr = fieldError('description');
  const yearErr = fieldError('foundedYear');

  return (
    <form key={formKey} action={formAction} className="flex flex-col gap-5" noValidate>
      <header className="flex flex-col gap-1">
        <h1 className="text-xl font-semibold text-text">{t('basics.heading')}</h1>
        <p className="text-base text-muted">{t('basics.lead')}</p>
      </header>
      <FormError code={formCode} />
      {initial ? <input type="hidden" name="orgId" value={initial.id} /> : null}

      <FormField id="displayName" label={t('basics.displayName')} error={nameErr}>
        <Input
          id="displayName"
          name="displayName"
          value={name}
          onChange={(e) => setName(e.target.value)}
          required
          maxLength={60}
          autoComplete="organization"
          autoFocus
          aria-invalid={!!nameErr}
          aria-describedby={describedBy('displayName', nameErr)}
        />
      </FormField>

      <FormField id="slug" label={t('basics.slug')} hint={slugHint} error={slugError}>
        <div className="flex items-center rounded-sm border border-border-strong bg-surface-sunken has-[:focus-visible]:border-primary">
          <span className="pl-3 text-base text-subtle" aria-hidden>
            /
          </span>
          <Input
            id="slug"
            name="slug"
            value={slug}
            readOnly={locked}
            onChange={(e) => {
              setSlugTouched(true);
              setSlugInput(e.target.value.toLowerCase());
            }}
            required
            maxLength={40}
            spellCheck={false}
            autoCapitalize="none"
            className="border-0 bg-transparent pl-0.5"
            aria-invalid={!!slugError}
            aria-describedby={describedBy('slug', slugError)}
          />
        </div>
      </FormField>

      <FormField id="industry" label={t('basics.industry')} error={industryErr}>
        <Select
          id="industry"
          name="industry"
          defaultValue={value('industry', initial?.industry ?? 'retail')}
          aria-invalid={!!industryErr}
          aria-describedby={describedBy('industry', industryErr)}
        >
          {INDUSTRIES.map((i) => (
            <option key={i} value={i}>
              {t(`basics.industries.${i}`)}
            </option>
          ))}
        </Select>
      </FormField>

      <FormField id="description" label={t('basics.description')} optionalLabel={t('optional')} error={descErr}>
        <Textarea
          id="description"
          name="description"
          maxLength={500}
          defaultValue={value('description', initial?.description)}
          aria-invalid={!!descErr}
          aria-describedby={describedBy('description', descErr)}
        />
      </FormField>

      <FormField id="foundedYear" label={t('basics.foundedYear')} optionalLabel={t('optional')} error={yearErr}>
        <Input
          id="foundedYear"
          name="foundedYear"
          inputMode="numeric"
          maxLength={4}
          className="num max-w-32"
          defaultValue={value('foundedYear', initial?.founded_year?.toString())}
          aria-invalid={!!yearErr}
          aria-describedby={describedBy('foundedYear', yearErr)}
        />
      </FormField>

      <StepActions />
    </form>
  );
}
