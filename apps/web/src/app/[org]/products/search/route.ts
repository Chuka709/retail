import { NextResponse } from 'next/server';
import { parseListParams } from '@/features/catalog';
import { searchProducts } from '@/features/catalog/server';
import { getSessionContext } from '@/features/organizations/server';

/**
 * Бичих явцад хайх: барааны жагсаалтын хуудас энэ JSON-оор үр дүнгээ шинэчилнэ
 * (хуудсыг бүтнээр нь дахин ачаалахгүй). 50 мөрөөс илүүг буцаахгүй, кэшлэхгүй.
 */
export async function GET(req: Request, { params }: RouteContext<'/[org]/products/search'>) {
  const { org: slug } = await params;
  const ctx = await getSessionContext(slug);
  if (!ctx) return NextResponse.json({ error: 'not_found' }, { status: 404 });
  const sp = new URL(req.url).searchParams;
  const s = parseListParams((k) => sp.get(k));
  const result = await searchProducts(ctx.organization.id, s);
  return NextResponse.json(result, { headers: { 'Cache-Control': 'private, no-store' } });
}
