import { createServerClient } from '@supabase/ssr';
import { type NextRequest, NextResponse } from 'next/server';
import { env } from '@/lib/env';

// /auth: OAuth, имэйлийн холбоос (нууц үг сэргээх) хүлээж авах маршрут.
const PUBLIC_PATHS = ['/login', '/auth'];

/** Хүсэлт бүрт сешнийг сэргээнэ. DB асуулга хийхгүй (04 §2: proxy.ts). */
export async function updateSession(request: NextRequest) {
  // Гадны POS-ын API: cookie сешн биш, API түлхүүрээр (route handler дотор шалгана).
  if (request.nextUrl.pathname.startsWith('/api/v1/')) return NextResponse.next({ request });
  let response = NextResponse.next({ request });
  const supabase = createServerClient(env.NEXT_PUBLIC_SUPABASE_URL, env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, {
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll: (list) => {
        for (const { name, value } of list) request.cookies.set(name, value);
        response = NextResponse.next({ request });
        for (const { name, value, options } of list) response.cookies.set(name, value, options);
      },
    },
  });

  // getClaims() токеныг шалгаж, хугацаа дууссан бол refresh хийнэ.
  const { data } = await supabase.auth.getClaims();
  const path = request.nextUrl.pathname;
  const isPublic = PUBLIC_PATHS.some((p) => path === p || path.startsWith(`${p}/`));
  if (!data?.claims && !isPublic) {
    const url = request.nextUrl.clone();
    url.pathname = '/login';
    url.search = path === '/' ? '' : `?next=${encodeURIComponent(path + request.nextUrl.search)}`;
    return NextResponse.redirect(url);
  }
  return response;
}
