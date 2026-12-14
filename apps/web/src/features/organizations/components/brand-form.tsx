'use client';
import { CircleAlert, CircleCheck } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { describedBy, FormField } from '@/components/patterns/form-field';
import { Input, inputClass, Textarea } from '@/components/ui/input';
import { logoUrl } from '@/lib/brand/logo-url';
import { buildPalette, isHexColor } from '@/lib/brand/palette';
import { cn } from '@/lib/cn';
import { saveBrandAction } from '../server/actions';
import { DashboardMini, ReceiptMini } from './brand-preview';
import { LogoInput } from './logo-input';
import { FormError, StepActions } from './step-actions';
import { useStepForm } from './use-step-form';

export type BrandInitial = {
  id: string;
  slug: string;
  display_name: string;
  branding: {
    primary?: string;
    secondary?: string;
    logo_light?: string;
    logo_dark?: string;
    receipt_footer?: string;
  };
};

const DEFAULT_PRIMARY = '#2347C8';
const FOOTER_MAX = 120;

/** Өнгө сонгогч + hex талбар хамт (гараар бичих, эсвэл сонгох). */
function ColorField({
  id,
  name,
  label,
  hint,
  value,
  onChange,
  error,
  optionalLabel,
}: {
  id: string;
  name: string;
  label: string;
  hint?: string;
  value: string;
  onChange: (v: string) => void;
  error?: string | undefined;
  optionalLabel?: string;
}) {
  return (
    <FormField id={id} label={label} hint={hint} error={error} optionalLabel={optionalLabel}>
      <div className="flex items-center gap-2">
        <input
          type="color"
          aria-label={label}
          value={isHexColor(value) ? value.toLowerCase() : '#000000'}
          onChange={(e) => onChange(e.target.value.toUpperCase())}
          className={cn(inputClass, 'h-11 w-14 cursor-pointer p-1')}
        />
        <Input
          id={id}
          name={name}
          value={value}
          onChange={(e) => onChange(e.target.value.trim())}
          maxLength={7}
          spellCheck={false}
          autoCapitalize="characters"
          className="num max-w-36 uppercase"
          aria-invalid={!!error}
          aria-describedby={describedBy(id, error)}
        />
      </div>
    </FormField>
  );
}

export function BrandForm({ org }: { org: BrandInitial }) {
  const t = useTranslations('onboarding');
  const { formAction, fieldError, value, formCode, formKey } = useStepForm(saveBrandAction);
  const b = org.branding;

  const [primary, setPrimary] = useState(() => value('primary', b.primary ?? DEFAULT_PRIMARY));
  const [secondary, setSecondary] = useState(() => value('secondary', b.secondary));
  const [footer, setFooter] = useState(() => value('receiptFooter', b.receipt_footer));
  const [logoLight, setLogoLight] = useState(() => value('logoLight', b.logo_light));
  const [logoDark, setLogoDark] = useState(() => value('logoDark', b.logo_dark));
  const [showSource, setShowSource] = useState(false);

  // Бичиж байхад буруу hex байвал сүүлийн зөв өнгөөр урьдчилан харуулна.
  const [lastValid, setLastValid] = useState(isHexColor(primary) ? primary : DEFAULT_PRIMARY);
  if (isHexColor(primary) && primary !== lastValid) setLastValid(primary);
  const palette = buildPalette(lastValid);
  const adjusted = palette.adjusted.light || palette.adjusted.dark;

  const primaryErr = fieldError('primary');
  const secondaryErr = fieldError('secondary');
  const footerErr = fieldError('receiptFooter');
  const name = org.display_name;

  return (
    <form
      key={formKey}
      action={formAction}
      className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,22rem)]"
      noValidate
    >
      <div className="flex flex-col gap-6">
        <header className="flex flex-col gap-1">
          <h1 className="text-xl font-semibold text-text">{t('brand.heading')}</h1>
          <p className="text-base text-muted">{t('brand.lead')}</p>
        </header>
        <FormError code={formCode} />
        <input type="hidden" name="orgId" value={org.id} />
        <input type="hidden" name="slug" value={org.slug} />

        <fieldset className="flex flex-col gap-3">
          <legend className="mb-1 text-sm font-medium text-text">
            {t('brand.logo')}
            <span className="ml-1 font-normal text-muted">{t('optional')}</span>
          </legend>
          <div className="grid gap-4 sm:grid-cols-2">
            <LogoInput
              orgId={org.id}
              name="logoLight"
              label={t('brand.logoLight')}
              initialPath={logoLight || undefined}
              onChange={setLogoLight}
            />
            <LogoInput
              orgId={org.id}
              name="logoDark"
              label={t('brand.logoDark')}
              initialPath={logoDark || undefined}
              onChange={setLogoDark}
              dark
            />
          </div>
          <p className="text-sm text-muted">
            {t('brand.logoHint')}. {t('brand.logoDarkFallback')}
          </p>
        </fieldset>

        <div className="flex flex-col gap-3">
          <ColorField
            id="primary"
            name="primary"
            label={t('brand.primary')}
            hint={t('brand.primaryHint')}
            value={primary}
            onChange={setPrimary}
            error={primaryErr}
          />
          <div
            role="status"
            className={cn(
              'flex items-start gap-2 rounded-sm px-3 py-2 text-sm',
              adjusted ? 'bg-warning-bg text-warning' : 'bg-success-bg text-success',
            )}
          >
            {adjusted ? (
              <CircleAlert aria-hidden size={16} className="mt-0.5 shrink-0" />
            ) : (
              <CircleCheck aria-hidden size={16} className="mt-0.5 shrink-0" />
            )}
            <div className="flex flex-col gap-1">
              <span>{adjusted ? t('brand.adjusted') : t('brand.readable')}</span>
              {adjusted ? (
                <span className="num">
                  {t('brand.adjustedDetail', {
                    light: palette.light.primary.toUpperCase(),
                    dark: palette.dark.primary.toUpperCase(),
                  })}
                </span>
              ) : null}
              {adjusted ? (
                <button
                  type="button"
                  className="self-start text-sm font-medium underline underline-offset-2"
                  aria-expanded={showSource}
                  onClick={() => setShowSource((v) => !v)}
                >
                  {t('brand.showSource')}
                </button>
              ) : null}
              {adjusted && showSource ? (
                <span className="flex items-center gap-2">
                  {(
                    [
                      [palette.source, t('brand.sourceColor')],
                      [palette.light.primary, t('brand.lightColor')],
                      [palette.dark.primary, t('brand.darkColor')],
                    ] as const
                  ).map(([c, label]) => (
                    <span key={label} className="flex items-center gap-1 text-xs text-text">
                      {/* Swatch: шалгасан hex тул inline style аюулгүй */}
                      <span className="size-4 rounded-sm border border-border" style={{ backgroundColor: c }} />
                      {label}
                    </span>
                  ))}
                </span>
              ) : null}
            </div>
          </div>
        </div>

        <ColorField
          id="secondary"
          name="secondary"
          label={t('brand.secondary')}
          optionalLabel={t('optional')}
          value={secondary}
          onChange={setSecondary}
          error={secondaryErr}
        />

        <FormField
          id="receiptFooter"
          label={t('brand.receiptFooter')}
          optionalLabel={t('optional')}
          hint={t('brand.receiptFooterHint', { count: footer.length })}
          error={footerErr}
        >
          <Textarea
            id="receiptFooter"
            name="receiptFooter"
            value={footer}
            onChange={(e) => setFooter(e.target.value.slice(0, FOOTER_MAX))}
            maxLength={FOOTER_MAX}
            rows={2}
            aria-invalid={!!footerErr}
            aria-describedby={describedBy('receiptFooter', footerErr)}
          />
        </FormField>

        <StepActions backHref={`/onboarding/3?org=${encodeURIComponent(org.slug)}`} finish />
      </div>

      <aside aria-label={t('brand.preview')} className="flex flex-col gap-3 lg:sticky lg:top-6 lg:self-start">
        <div>
          <h2 className="text-md font-medium text-text">{t('brand.preview')}</h2>
          <p className="text-sm text-muted">{t('brand.previewHint')}</p>
        </div>
        <DashboardMini mode="light" palette={palette} name={name} logoUrl={logoUrl(logoLight)} />
        <DashboardMini mode="dark" palette={palette} name={name} logoUrl={logoUrl(logoDark || logoLight)} />
        <ReceiptMini name={name} footer={footer} />
      </aside>
    </form>
  );
}
