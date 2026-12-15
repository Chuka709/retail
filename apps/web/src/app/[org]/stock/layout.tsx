import { notFound } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { TabLink } from '@/components/patterns/tab-link';
import { getSessionContext } from '@/features/organizations/server';

/** «Үлдэгдэл» хэсэг: Үлдэгдэл | Орлого, зарлага | Тооллого. stock.view огт алга бол 404. */
export default async function StockLayout({ children, params }: LayoutProps<'/[org]/stock'>) {
  const { org: slug } = await params;
  const ctx = await getSessionContext(slug);
  if (!ctx || !(ctx.permissions.includes('stock.view') || ctx.branch_permissions.includes('stock.view'))) notFound();
  const t = await getTranslations('stock');
  const base = `/${slug}/stock`;

  return (
    <div className="mx-auto flex max-w-6xl flex-col gap-6">
      <div className="flex flex-col gap-1">
        <h1 className="text-xl font-semibold">{t('title')}</h1>
        <p className="text-base text-muted">{t('lead')}</p>
      </div>
      <nav aria-label={t('title')} className="flex gap-1 overflow-x-auto border-b border-border">
        <TabLink href={base} except={[`${base}/documents`, `${base}/stocktakes`]}>
          {t('tabs.balances')}
        </TabLink>
        <TabLink href={`${base}/documents`}>{t('tabs.documents')}</TabLink>
        <TabLink href={`${base}/stocktakes`}>{t('tabs.stocktakes')}</TabLink>
      </nav>
      {children}
    </div>
  );
}
