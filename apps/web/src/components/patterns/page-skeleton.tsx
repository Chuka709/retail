/**
 * Хуудас солигдох хооронд шууд харагдах ноорог. Сервер хариу ирэхийг хүлээлгүй дарсан даруйд гарч,
 * next/link нь энэ хүртэлх хэсгийг урьдчилан ачаалдаг (dynamic хуудас ч гэсэн).
 */
export function PageSkeleton({ label }: { label: string }) {
  return (
    <div role="status" aria-live="polite" className="flex flex-col gap-4">
      <span className="sr-only">{label}</span>
      <div className="h-7 w-48 animate-pulse rounded-sm bg-surface-sunken motion-reduce:animate-none" />
      <div className="h-4 w-80 max-w-full animate-pulse rounded-sm bg-surface-sunken motion-reduce:animate-none" />
      <div className="h-64 w-full animate-pulse rounded-md border border-border bg-surface-sunken motion-reduce:animate-none" />
    </div>
  );
}
