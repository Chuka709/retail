'use client';
import { ImagePlus, X } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useId, useState } from 'react';
import { buttonClass } from '@/components/ui/button';
import { BRANDING_BUCKET as BUCKET, logoUrl } from '@/lib/brand/logo-url';
import { cn } from '@/lib/cn';
import { createClient } from '@/lib/supabase/browser';

const TYPES: Record<string, string> = { 'image/png': 'png', 'image/webp': 'webp', 'image/jpeg': 'jpg' };
const MAX_BYTES = 2 * 1024 * 1024;

/**
 * Логог Storage руу шууд хуулна: public-branding/{orgId}/… (RLS: settings.manage эрхтэй л бичнэ).
 * SVG хүлээж авахгүй (XSS). Хадгалсан замыг нуугдмал талбараар маягтад өгнө.
 */
export function LogoInput({
  orgId,
  name,
  label,
  initialPath,
  onChange,
  dark = false,
}: {
  orgId: string;
  name: string;
  label: string;
  initialPath: string | undefined;
  onChange?: (path: string) => void;
  dark?: boolean;
}) {
  const t = useTranslations();
  const id = useId();
  const [path, setPath] = useState(initialPath ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const set = (p: string) => {
    setPath(p);
    onChange?.(p);
  };

  async function upload(file: File) {
    setError(null);
    const ext = TYPES[file.type];
    if (!ext) return setError(t('errors.file_type'));
    if (file.size > MAX_BYTES) return setError(t('errors.file_too_large'));
    setBusy(true);
    const target = `${orgId}/${name === 'logoDark' ? 'logo-dark' : 'logo-light'}-${Date.now()}.${ext}`;
    const { error: err } = await createClient()
      .storage.from(BUCKET)
      .upload(target, file, { contentType: file.type, cacheControl: '31536000', upsert: false });
    setBusy(false);
    if (err) return setError(t('errors.upload_failed'));
    set(target);
  }

  const url = logoUrl(path);
  return (
    <div className="flex flex-col gap-2">
      <span className="text-sm text-muted">{label}</span>
      <div
        data-theme-scope={dark ? 'dark' : 'light'}
        className="flex h-20 items-center justify-center rounded-sm border border-dashed border-border-strong bg-surface"
      >
        {url ? (
          // biome-ignore lint/performance/noImgElement: Storage-ийн жижиг лого, next/image шаардлагагүй
          <img src={url} alt="" className="max-h-14 max-w-[80%] object-contain" />
        ) : (
          <ImagePlus aria-hidden className="text-subtle" size={22} />
        )}
      </div>
      <input type="hidden" name={name} value={path} />
      <div className="flex items-center gap-2">
        <label
          htmlFor={id}
          className={cn(buttonClass('secondary', 'sm'), 'cursor-pointer has-[:focus-visible]:outline-2')}
        >
          {busy ? t('onboarding.brand.logoUploading') : t('onboarding.brand.logoUpload')}
          <input
            id={id}
            type="file"
            accept="image/png,image/webp,image/jpeg"
            className="sr-only"
            disabled={busy}
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void upload(f);
              e.target.value = '';
            }}
          />
        </label>
        {path ? (
          <button type="button" className={buttonClass('ghost', 'sm')} onClick={() => set('')}>
            <X aria-hidden size={14} />
            {t('onboarding.brand.logoRemove')}
          </button>
        ) : null}
      </div>
      {error ? (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      ) : null}
    </div>
  );
}
