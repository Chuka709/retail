'use client';
import { CircleAlert, Copy, KeyRound, LoaderCircle } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useFormatter, useTranslations } from 'next-intl';
import { useState } from 'react';
import { FormField } from '@/components/patterns/form-field';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input, Select } from '@/components/ui/input';
import { errorKey } from '@/lib/errors';
import { createClient } from '@/lib/supabase/browser';

type Key = {
  id: string;
  name: string;
  key_prefix: string;
  branch_ids: string[] | null;
  expires_at: string | null;
  last_used_at: string | null;
  revoked_at: string | null;
  created_at: string;
};

/** API түлхүүр үүсгэх (нэг удаа харуулна), жагсаах, хүчингүй болгох. Эрхийг RPC шалгана. */
export function ApiKeysPanel({
  orgId,
  branches,
  keys,
}: {
  orgId: string;
  branches: { id: string; code: string; name: string }[];
  keys: Key[];
}) {
  const t = useTranslations('integrations');
  const te = useTranslations('errors');
  const format = useFormatter();
  const router = useRouter();
  const [name, setName] = useState('');
  const [branchId, setBranchId] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [created, setCreated] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const branchName = new Map(branches.map((b) => [b.id, `${b.code} · ${b.name}`]));

  async function create(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    const { data, error: err } = await createClient().rpc('create_api_key', {
      p_org: orgId,
      p: { name: name.trim(), branch_id: branchId || null },
    });
    setBusy(false);
    if (err) return setError(te(errorKey(err)));
    setCreated((data as { key: string }).key);
    setCopied(false);
    setName('');
    router.refresh();
  }

  async function revoke(k: Key) {
    if (!window.confirm(t('revokeConfirm', { name: k.name }))) return;
    setError(null);
    const { error: err } = await createClient().rpc('revoke_api_key', { p_key_id: k.id });
    if (err) return setError(te(errorKey(err)));
    router.refresh();
  }

  const status = (k: Key) =>
    k.revoked_at ? t('revoked') : k.expires_at && new Date(k.expires_at) <= new Date() ? t('expired') : t('active');

  return (
    <div className="flex flex-col gap-6">
      <Card className="flex flex-col gap-4 p-6">
        <h2 className="text-lg font-semibold">{t('addTitle')}</h2>
        <form onSubmit={create} className="grid gap-4 sm:grid-cols-3 sm:items-end">
          <FormField id="key-name" label={t('name')}>
            <Input
              id="key-name"
              value={name}
              maxLength={80}
              placeholder={t('namePlaceholder')}
              onChange={(e) => setName(e.target.value)}
              disabled={busy}
              required
            />
          </FormField>
          <FormField id="key-branch" label={t('branch')}>
            <Select id="key-branch" value={branchId} onChange={(e) => setBranchId(e.target.value)} disabled={busy}>
              <option value="">{t('allBranches')}</option>
              {branches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.code} · {b.name}
                </option>
              ))}
            </Select>
          </FormField>
          <Button type="submit" disabled={busy || name.trim().length < 2}>
            {busy ? (
              <LoaderCircle aria-hidden size={16} className="animate-spin motion-reduce:animate-none" />
            ) : (
              <KeyRound aria-hidden size={16} />
            )}
            {t('create')}
          </Button>
        </form>
        {created ? (
          <div role="status" className="flex flex-col gap-2 rounded-md bg-warning-bg px-4 py-3">
            <p className="text-sm font-medium">{t('createdTitle')}</p>
            <div className="flex flex-wrap items-center gap-2">
              <code className="num break-all rounded-sm bg-surface px-2 py-1.5 text-sm">{created}</code>
              <Button
                variant="secondary"
                size="sm"
                onClick={async () => {
                  await navigator.clipboard.writeText(created);
                  setCopied(true);
                }}
              >
                <Copy aria-hidden size={14} />
                {copied ? t('copied') : t('copy')}
              </Button>
            </div>
            <p className="text-sm text-muted">{t('createdHint')}</p>
          </div>
        ) : null}
        {error ? (
          <p className="flex items-center gap-1.5 text-sm text-danger" role="alert">
            <CircleAlert aria-hidden size={14} />
            {error}
          </p>
        ) : null}
      </Card>

      <Card className="overflow-x-auto">
        {keys.length === 0 ? (
          <div className="flex flex-col gap-1 p-6">
            <p className="text-base font-medium">{t('emptyTitle')}</p>
            <p className="text-sm text-muted">{t('emptyLead')}</p>
          </div>
        ) : (
          <table className="w-full text-left text-sm">
            <thead className="border-b border-border text-muted">
              <tr>
                <th className="px-4 py-3 font-medium">{t('name')}</th>
                <th className="px-4 py-3 font-medium">{t('prefix')}</th>
                <th className="px-4 py-3 font-medium">{t('branch')}</th>
                <th className="px-4 py-3 font-medium">{t('lastUsed')}</th>
                <th className="px-4 py-3 font-medium">{t('status')}</th>
                <th className="px-4 py-3">
                  <span className="sr-only">{t('actions')}</span>
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {keys.map((k) => (
                <tr key={k.id}>
                  <td className="px-4 py-3 font-medium">{k.name}</td>
                  <td className="num px-4 py-3 text-muted">{k.key_prefix}…</td>
                  <td className="px-4 py-3">
                    {k.branch_ids?.length
                      ? k.branch_ids.map((id) => branchName.get(id) ?? '—').join(', ')
                      : t('allBranches')}
                  </td>
                  <td className="px-4 py-3 text-muted">
                    {k.last_used_at
                      ? format.dateTime(new Date(k.last_used_at), { dateStyle: 'medium', timeStyle: 'short' })
                      : t('never')}
                  </td>
                  <td className="px-4 py-3">{status(k)}</td>
                  <td className="px-4 py-3 text-right">
                    {k.revoked_at ? null : (
                      <Button variant="ghost" size="sm" onClick={() => revoke(k)}>
                        {t('revoke')}
                      </Button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>
    </div>
  );
}
