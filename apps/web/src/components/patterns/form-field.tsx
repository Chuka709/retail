import { CircleAlert } from 'lucide-react';
import type { ReactNode } from 'react';

/**
 * Label дээр, тайлбар доор, алдаа улаанаар + дүрс (зөвхөн өнгөөр биш). Заавал бус талбарт «(заавал биш)».
 * children нь id={id} aria-describedby={describedBy(id)} aria-invalid авна.
 */
export function FormField({
  id,
  label,
  hint,
  error,
  optionalLabel,
  children,
}: {
  id: string;
  label: ReactNode;
  hint?: ReactNode;
  error?: string | undefined;
  optionalLabel?: string | undefined;
  children: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="text-sm font-medium text-text">
        {label}
        {optionalLabel ? <span className="ml-1 font-normal text-muted">{optionalLabel}</span> : null}
      </label>
      {children}
      {error ? (
        <p id={`${id}-error`} className="flex items-center gap-1.5 text-sm text-danger" role="alert">
          <CircleAlert aria-hidden size={14} />
          {error}
        </p>
      ) : hint ? (
        <p id={`${id}-hint`} className="text-sm text-muted">
          {hint}
        </p>
      ) : null}
    </div>
  );
}

export function describedBy(id: string, error?: string) {
  return error ? `${id}-error` : `${id}-hint`;
}
