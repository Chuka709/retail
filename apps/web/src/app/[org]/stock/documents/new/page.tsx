import { ChevronLeft } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { getSessionContext } from '@/features/organizations/server';
import { StockDocumentForm, todayIn } from '@/features/stock';

export async function generateMetadata({ searchParams }: PageProps<'/[org]/stock/documents/new'>): Promise<Metadata> {
  const sp = (await searchParams) as Record<string, string | undefined>;
  const t = await getTranslations('stock.doc');
  return { title: sp.kind === 'issue' ? t('issueTitle') : t('receiptTitle') };
}

/** Орлого эсвэл зарлагын шинэ баримт. Эрхийг (stock.adjust) RPC салбар бүрээр шалгана. */
export default async function NewStockDocumentPage({ params, searchParams }: PageProps<'/[org]/stock/documents/new'>) {
  const { org: slug } = await params;
  const sp = (await searchParams) as Record<string, string | undefined>;
  const ctx = await getSessionContext(slug);
  if (!ctx) notFound();
  const t = await getTranslations('stock');
  const kind = sp.kind === 'issue' ? 'issue' : 'receipt';
  const base = `/${slug}/stock`;
  const allowed = ctx.permissions.includes('stock.adjust') || ctx.branch_permissions.includes('stock.adjust');
  const branchId = ctx.branches.find((b) => b.id === sp.branch)?.id ?? ctx.branches[0]?.id ?? '';

  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-4">
      <div className="flex flex-col gap-2">
        <Link
          href={`${base}/documents`}
          className="inline-flex w-fit items-center gap-1 text-sm text-muted hover:text-text"
        >
          <ChevronLeft aria-hidden size={16} />
          {t('doc.back')}
        </Link>
        <h2 className="text-lg font-semibold">{t(kind === 'issue' ? 'doc.issueTitle' : 'doc.receiptTitle')}</h2>
        <p className="text-sm text-muted">{t(kind === 'issue' ? 'doc.issueLead' : 'doc.receiptLead')}</p>
      </div>
      {!allowed ? (
        <p role="status" className="rounded-md bg-warning-bg px-4 py-3 text-sm">
          {t('needRole')}
        </p>
      ) : !ctx.branches.length ? (
        <p className="text-sm text-muted">{t('noBranches')}</p>
      ) : (
        <StockDocumentForm
          key={kind}
          orgId={ctx.organization.id}
          base={base}
          kind={kind}
          branches={ctx.branches}
          initialBranchId={branchId}
          today={todayIn('Asia/Ulaanbaatar')}
        />
      )}
    </div>
  );
}
