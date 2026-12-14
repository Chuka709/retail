import 'server-only';
import { createServerClient } from '@supabase/ssr';
import { cookies } from 'next/headers';
import { cache } from 'react';
import { env } from '@/lib/env';

/** RSC, Server Action-д: хэрэглэгчийн JWT-тэй клиент (RLS ажиллана). */
export async function createClient() {
  const cookieStore = await cookies();
  return createServerClient(env.NEXT_PUBLIC_SUPABASE_URL, env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, {
    cookies: {
      getAll: () => cookieStore.getAll(),
      setAll: (list) => {
        try {
          for (const { name, value, options } of list) cookieStore.set(name, value, options);
        } catch {
          // RSC-ээс дуудахад cookie бичих боломжгүй; proxy.ts сешнийг сэргээнэ.
        }
      },
    },
  });
}

/**
 * Нэвтэрсэн хэрэглэгч (JWT-ийн гарын үсгийг шалгасан claims). Нэг хүсэлтэд нэг удаа.
 * getSession()-д итгэхгүй: cookie-г хэрэглэгч өөрчилж болно.
 */
export const getUser = cache(async () => {
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  const claims = data?.claims;
  if (!claims?.sub) return null;
  // app_metadata-г зөвхөн сервер (secret түлхүүр) бичнэ: PIN-ээр нэвтэрдэг ажилтны данс.
  const appMeta = claims.app_metadata as { staff?: unknown } | undefined;
  return {
    id: claims.sub,
    email: typeof claims.email === 'string' ? claims.email : null,
    isStaff: appMeta?.staff === true,
  };
});
