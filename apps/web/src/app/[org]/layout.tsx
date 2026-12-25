import {
  BarChart3,
  Boxes,
  FileUp,
  KeyRound,
  LayoutDashboard,
  Package,
  ScanBarcode,
  Settings,
  ShieldCheck,
  Store,
  TrendingUp,
  Users,
} from 'lucide-react';
import { notFound, redirect } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { AppShell, type NavItem } from '@/components/patterns/app-shell';
import { buttonClass } from '@/components/ui/button';
import { logoutAction } from '@/features/auth';
import { getSessionContext } from '@/features/organizations/server';
import { ThemeSwitch } from '@/features/settings';
import { logoUrl } from '@/lib/brand/logo-url';
import { brandCss } from '@/lib/brand/palette';
import { readTheme } from '@/lib/theme';

/**
 * Байгууллагын хүрээ: get_session_context нэг RPC (React cache-тэй, хуудас дахин дуудахад DB-д очихгүй).
 * Гишүүн биш эсвэл байхгүй бол адилхан 404 — байгууллага байгаа эсэхийг задруулахгүй.
 */
export default async function OrgLayout({ children, params }: LayoutProps<'/[org]'>) {
  const { org: slug } = await params;
  const ctx = await getSessionContext(slug);
  if (!ctx) notFound();
  const org = ctx.organization;
  if (org.status === 'onboarding') redirect(`/onboarding/${Math.min(org.onboarding_step, 4)}?org=${org.slug}`);

  const [t, theme] = await Promise.all([getTranslations(), readTheme()]);
  const css = brandCss(org.branding);
  const base = `/${org.slug}`;
  const lightLogo = logoUrl(org.branding.logo_light);
  const darkLogo = logoUrl(org.branding.logo_dark);
  // Бараан сэдэвт бараан лого; «Төхөөрөмжөөр» үед <picture>-ээр браузер сонгоно.
  const logo = theme === 'dark' ? (darkLogo ?? lightLogo) : (lightLogo ?? darkLogo);
  const logoDark = theme === 'system' && lightLogo ? darkLogo : null;
  const soon = t('dashboard.checklist.soon');
  const nav: NavItem[] = [
    { href: `${base}/dashboard`, label: t('nav.dashboard'), Icon: LayoutDashboard },
    ...(ctx.permissions.includes('sales.create') || ctx.branch_permissions.includes('sales.create')
      ? [{ href: `${base}/pos`, label: t('nav.pos'), Icon: ScanBarcode }]
      : []),
    { href: `${base}/sales`, label: t('nav.sales'), Icon: TrendingUp, soonLabel: soon },
    { href: `${base}/products`, label: t('nav.products'), Icon: Package },
    ...(ctx.permissions.includes('stock.view') || ctx.branch_permissions.includes('stock.view')
      ? [{ href: `${base}/stock`, label: t('nav.stock'), Icon: Boxes }]
      : []),
    ...(['imports.manage', 'sales.create', 'stock.adjust'].some(
      (p) => ctx.permissions.includes(p) || ctx.branch_permissions.includes(p),
    )
      ? [{ href: `${base}/imports`, label: t('nav.imports'), Icon: FileUp }]
      : []),
    { href: `${base}/branches`, label: t('nav.branches'), Icon: Store },
    ...(ctx.permissions.includes('members.manage')
      ? [{ href: `${base}/staff`, label: t('nav.staff'), Icon: Users }]
      : []),
    ...(ctx.permissions.includes('members.manage') ||
    ctx.branch_permissions.includes('members.manage') ||
    ctx.permissions.includes('roles.manage')
      ? [{ href: `${base}/members`, label: t('nav.access'), Icon: ShieldCheck }]
      : []),
    ...(ctx.permissions.includes('integrations.manage')
      ? [{ href: `${base}/integrations`, label: t('nav.integrations'), Icon: KeyRound }]
      : []),
    { href: `${base}/reports`, label: t('nav.reports'), Icon: BarChart3, soonLabel: soon },
    ...(ctx.permissions.includes('settings.manage')
      ? [{ href: `${base}/settings`, label: t('nav.settings'), Icon: Settings }]
      : []),
  ];

  return (
    <>
      {/* Зөвхөн шалгасан hex-ээс үүссэн CSS (brandCss) — хэрэглэгчийн текст орохгүй. */}
      {css ? (
        <style precedence="default" href={`brand-${org.id}`}>
          {css}
        </style>
      ) : null}
      <AppShell
        navLabel={t('nav.dashboard')}
        brand={
          <span className="flex items-center gap-2">
            {logo ? (
              <picture className="flex size-7 items-center justify-center">
                {logoDark ? <source srcSet={logoDark} media="(prefers-color-scheme: dark)" /> : null}
                <img src={logo} alt="" className="max-h-7 max-w-7 object-contain" />
              </picture>
            ) : (
              <span className="flex size-7 items-center justify-center rounded-sm bg-primary text-sm font-semibold text-primary-fg">
                {org.display_name.trim().charAt(0).toUpperCase()}
              </span>
            )}
            <span className="truncate text-base font-semibold">{org.display_name}</span>
          </span>
        }
        nav={nav}
        actions={
          <>
            <ThemeSwitch value={theme} />
            <form action={logoutAction}>
              <button type="submit" className={buttonClass('ghost', 'sm')}>
                {t('auth.logout')}
              </button>
            </form>
          </>
        }
      >
        {children}
      </AppShell>
    </>
  );
}
