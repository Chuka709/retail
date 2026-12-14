import type { InputHTMLAttributes, TextareaHTMLAttributes } from 'react';
import { cn } from '@/lib/cn';

export const inputClass = cn(
  'w-full rounded-sm border border-border-strong bg-surface px-3 text-base text-text',
  'placeholder:text-subtle focus-visible:border-primary',
  'aria-invalid:border-danger disabled:bg-surface-sunken disabled:text-muted',
);

export function Input({ className, ...props }: InputHTMLAttributes<HTMLInputElement>) {
  return <input className={cn(inputClass, 'h-11', className)} {...props} />;
}

export function Textarea({ className, ...props }: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return <textarea className={cn(inputClass, 'min-h-24 py-2', className)} {...props} />;
}

export function Select({ className, ...props }: React.SelectHTMLAttributes<HTMLSelectElement>) {
  return <select className={cn(inputClass, 'h-11', className)} {...props} />;
}
