'use server';
import 'server-only';
import { cookies } from 'next/headers';
import { createClient, getUser } from '@/lib/supabase/server';
import { isTheme, THEME_COOKIE } from '@/lib/theme';

/** Сэдэв: cookie (анивчихгүй SSR-д) + profiles.theme (өөр төхөөрөмжид). */
export async function setThemeAction(theme: string): Promise<void> {
  if (!isTheme(theme)) return;
  (await cookies()).set(THEME_COOKIE, theme, {
    path: '/',
    maxAge: 60 * 60 * 24 * 365,
    sameSite: 'lax',
    httpOnly: false,
  });
  const user = await getUser();
  if (user) {
    const supabase = await createClient();
    await supabase.from('profiles').update({ theme }).eq('id', user.id);
  }
}
