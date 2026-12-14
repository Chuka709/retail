import { isValidSlug } from '@retail/shared/slug';
import { notFound, redirect } from 'next/navigation';

export default async function OrgIndex({ params }: PageProps<'/[org]'>) {
  const { org } = await params;
  if (!isValidSlug(org)) notFound();
  redirect(`/${org}/dashboard`);
}
