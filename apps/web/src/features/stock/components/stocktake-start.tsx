'use client';
import { LoaderCircle, Plus } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input, Select } from '@/components/ui/input';
import { errorKey } from '@/lib/errors';
import { createClient } from '@/lib/supabase/browser';

/** Тооллого эхлэх: салбар бүрт нэг л нээлттэй тооллого (DB-ийн unique index). */
export function StocktakeStart({
  orgId,
  base,
  branches,
}: {
  orgId: string;
  base: string;
  branches: { id: string; code: string; name: string }[];
}) {
  const t = useTranslations('stock');
  const te = useTranslations('errors');
  const router = useRouter();
  const [branchId, setBranchId] = useState(branches[0]?.id ?? '');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function start(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    const { data, error: err } = await createClient().rpc('stocktake_start', {
      p_org: orgId,
      p: { branch_id: branchId, note: note.trim() || null },
    });
    if (err) {
      setBusy(false);
      return setError(te(errorKey(err)));
    }
    router.push(`${base}/stocktakes/${data as string}`);
  }

  return (
    <Card className="p-5">
      <form onSubmit={start} className="flex flex-col gap-3">
        <div className="flex flex-col gap-1">
          <h2 className="text-base font-semibold">{t('take.start')}</h2>
          <p className="text-sm text-muted">{t('take.lead')}</p>
        </div>
        <div className="grid gap-2 sm:grid-cols-[minmax(0,14rem)_minmax(0,1fr)_auto]">
          <Select
            aria-label={t('branch')}
            value={branchId}
            onChange={(e) => setBranchId(e.target.value)}
            disabled={busy}
          >
            {branches.map((b) => (
              <option key={b.id} value={b.id}>
                {b.code} · {b.name}
              </option>
            ))}
          </Select>
          <Input
            aria-label={t('take.note')}
            placeholder={t('take.notePlaceholder')}
            value={note}
            maxLength={200}
            onChange={(e) => setNote(e.target.value)}
            disabled={busy}
          />
          <Button type="submit" disabled={busy || !branchId}>
            {busy ? (
              <LoaderCircle aria-hidden size={16} className="animate-spin motion-reduce:animate-none" />
            ) : (
              <Plus aria-hidden size={16} />
            )}
            {busy ? t('take.starting') : t('take.start')}
          </Button>
        </div>
        {error ? (
          <p role="alert" className="text-sm text-danger">
            {error}
          </p>
        ) : null}
      </form>
    </Card>
  );
}
