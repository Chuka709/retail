'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import type { ReactNode } from 'react';
import { cn } from '@/lib/cn';

/** Клиент компонент тул дүрсийг (функц биш) бэлэн элемент байдлаар авна. Идэвхтэй цэсийг одоогийн замаас тодорхойлно (layout нь замыг мэддэггүй). */
export function NavLink({ href, label, icon }: { href: string; label: string; icon: ReactNode }) {
  const path = usePathname();
  const active = path === href || path.startsWith(`${href}/`);
  return (
    <Link
      href={href}
      aria-current={active ? 'page' : undefined}
      className={cn(
        'flex h-9 shrink-0 items-center gap-2.5 rounded-sm px-2.5 text-sm',
        active
          ? 'bg-primary-soft font-medium text-primary-soft-fg'
          : 'text-muted hover:bg-surface-sunken hover:text-text',
      )}
    >
      {icon}
      {label}
    </Link>
  );
}
