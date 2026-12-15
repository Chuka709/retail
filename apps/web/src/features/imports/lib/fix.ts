import {
  IMPORT_FIELDS,
  type ImportEntity,
  type ImportField,
  type Mapping,
  normalizeRow,
  type RowError,
} from '@retail/shared/import';

export type EditValues = Partial<Record<ImportField, string>>;

/**
 * Засварын утгыг файлынхтай ижил задлагчаар хэвшүүлнэ (мөнгө, SKU, огноо, НӨАТ, төлбөр).
 * Алдаагүй бол серверт илгээх {raw, normalized}, алдаатай бол талбар бүрийн алдааг буцаана.
 */
export function normalizeEdited(
  entity: ImportEntity,
  values: EditValues,
): { ok: true; raw: EditValues; normalized: EditValues } | { ok: false; errors: RowError[] } {
  const fields = IMPORT_FIELDS[entity].map((f) => f.key);
  const mapping: Mapping = {};
  const cells = fields.map((k, i) => {
    mapping[k] = i;
    return (values[k] ?? '').trim();
  });
  const r = normalizeRow(entity, cells, mapping);
  if (!r) return { ok: false, errors: [{ field: fields[0] as ImportField, code: 'required' }] };
  if (r.errors.length > 0) return { ok: false, errors: r.errors };
  return { ok: true, raw: r.raw, normalized: r.normalized };
}

/** Засварын маягтын анхны утга: файлын анхны текст (алдаатай утга ч харагдана). */
export function initialValues(entity: ImportEntity, raw: EditValues, normalized: Record<string, unknown> | null) {
  const out: EditValues = {};
  for (const f of IMPORT_FIELDS[entity]) {
    const n = normalized?.[f.key];
    // Сонголттой талбарт хэвшсэн код (standard, card), бусдад файлын текст.
    if ((f.key === 'vat' || f.key === 'payment') && typeof n === 'string') out[f.key] = n;
    else if (f.key === 'sold_at' && typeof n === 'string') out[f.key] = n.replace('T', ' ').slice(0, 16);
    else if (raw[f.key] != null) out[f.key] = raw[f.key];
    else if (typeof n === 'string') out[f.key] = n;
  }
  return out;
}
