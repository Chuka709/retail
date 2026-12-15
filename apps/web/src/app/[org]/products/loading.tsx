import { getTranslations } from 'next-intl/server';
import { PageSkeleton } from '@/components/patterns/page-skeleton';

export default async function Loading() {
  const t = await getTranslations();
  return <PageSkeleton label={t('app.loading')} />;
}
