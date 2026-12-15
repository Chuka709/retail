'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import type { ReactNode } from 'react';
import { cn } from '@/lib/cn';

/** Хуудасны доторх таб (доогуур зураастай). except: энэ замын доорх хуудсууд өөр табынх. */
export function TabLink({ href, except, children }: { href: string; except?: string; children: ReactNode }) {
  const path = usePathname();
  const under = path === href || path.startsWith(`${href}/`);
  const active = under && !(except && (path === except || path.startsWith(`${except}/`)));
  return (
    <Link
      href={href}
      aria-current={active ? 'page' : undefined}
      className={cn(
        '-mb-px flex h-10 items-center border-b-2 px-3 text-sm',
        active ? 'border-primary font-medium text-text' : 'border-transparent text-muted hover:text-text',
      )}
    >
      {children}
    </Link>
  );
}
