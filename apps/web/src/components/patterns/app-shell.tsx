import type { LucideIcon } from 'lucide-react';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { cn } from '@/lib/cn';

export type NavItem = { href: string; label: string; Icon: LucideIcon; active?: boolean; soonLabel?: string };

/**
 * Удирдлагын хүрээ: зүүн sidebar (lg+), жижиг дэлгэцэнд дээд мөрөнд гүйдэг цэс.
 * Feature-ээс хамаарахгүй: сэдэв солигч, гарах товчийг `actions`-аар дамжуулна.
 * TODO(1-р шат): 56px хумигдах, 1024-өөс доош Sheet, Ctrl+K, салбар сонгогч.
 */
export function AppShell({
  brand,
  nav,
  actions,
  navLabel,
  children,
}: {
  brand: ReactNode;
  nav: NavItem[];
  actions: ReactNode;
  navLabel: string;
  children: ReactNode;
}) {
  const links = nav.map(({ href, label, Icon, active, soonLabel }) =>
    soonLabel ? (
      <span
        key={href}
        aria-disabled
        title={soonLabel}
        className="flex h-9 shrink-0 items-center gap-2.5 rounded-sm px-2.5 text-sm text-subtle"
      >
        <Icon aria-hidden size={16} />
        {label}
      </span>
    ) : (
      <Link
        key={href}
        href={href}
        aria-current={active ? 'page' : undefined}
        className={cn(
          'flex h-9 shrink-0 items-center gap-2.5 rounded-sm px-2.5 text-sm',
          active
            ? 'bg-primary-soft font-medium text-primary-soft-fg'
            : 'text-muted hover:bg-surface-sunken hover:text-text',
        )}
      >
        <Icon aria-hidden size={16} />
        {label}
      </Link>
    ),
  );

  return (
    <div className="flex min-h-dvh">
      <aside className="hidden w-60 shrink-0 flex-col gap-4 border-r border-border bg-surface p-3 lg:flex">
        <div className="px-1.5 py-1">{brand}</div>
        <nav aria-label={navLabel} className="flex flex-col gap-0.5">
          {links}
        </nav>
      </aside>
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-14 items-center justify-between gap-3 border-b border-border bg-surface px-4 sm:px-6">
          <div className="lg:hidden">{brand}</div>
          <div className="hidden lg:block" />
          <div className="flex items-center gap-2">{actions}</div>
        </header>
        <nav
          aria-label={navLabel}
          className="flex gap-1 overflow-x-auto border-b border-border bg-surface px-3 py-1.5 lg:hidden"
        >
          {links}
        </nav>
        <main id="main" className="flex-1 px-4 py-6 sm:px-6 lg:px-8">
          {children}
        </main>
      </div>
    </div>
  );
}
