import { Card } from '@/components/ui/card';

/**
 * Тоон карт. value === null бол «Өгөгдөл ирээгүй» (0₮ биш — 07-review: хоосон ба тэг ялгаатай).
 */
export function StatCard({ label, value, noDataLabel }: { label: string; value: string | null; noDataLabel: string }) {
  return (
    <Card className="flex flex-col gap-1 p-4">
      <span className="text-sm text-muted">{label}</span>
      {value === null ? (
        <span className="text-md text-subtle">{noDataLabel}</span>
      ) : (
        <span className="num text-xl font-semibold text-text">{value}</span>
      )}
    </Card>
  );
}
