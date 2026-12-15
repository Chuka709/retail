'use client';
import { IMPORT_MAX_FILE_BYTES } from '@retail/shared/import';

export type ParsedSheet = {
  headers: unknown[];
  /** Толгойн доорх мөрүүд (хоосон мөрийг ч хадгална: мөрийн дугаар файлтай таарна). */
  rows: unknown[][];
  /** rows[0]-ийн файл дахь мөрийн дугаар (1-ээс): хэрэглэгч Excel-ээс яг тэр мөрийг олно. */
  firstRowNo: number;
  sha256: string;
};

export class FileReadError extends Error {
  constructor(public readonly code: 'too_large' | 'bad_type' | 'empty' | 'unreadable') {
    super(code);
  }
}

/**
 * Файлыг хөтөч дээр задална: сервер рүү файл илгээхгүй, Storage-д хадгалахгүй (free plan-д
 * egress, хадгалалт хэмнэнэ). Сангуудыг хэрэгтэй үед нь л ачаална (эхний ачаалалд нэмэгдэхгүй).
 * Excel-ийг Web Worker-гүй хувилбараар уншина: Next-ийн bundle-д worker файл алдагдах эрсдэлгүй.
 */
export async function parseFile(file: File): Promise<ParsedSheet> {
  if (file.size > IMPORT_MAX_FILE_BYTES) throw new FileReadError('too_large');
  const name = file.name.toLowerCase();
  const buf = await file.arrayBuffer();
  const sha256 = await digest(buf);

  let data: unknown[][];
  try {
    if (name.endsWith('.csv') || name.endsWith('.txt')) {
      data = await parseCsv(buf);
    } else if (name.endsWith('.xlsx')) {
      const { readSheet } = await import('read-excel-file/universal-single-thread');
      data = (await readSheet(buf)) as unknown[][];
    } else {
      throw new FileReadError('bad_type');
    }
  } catch (e) {
    if (e instanceof FileReadError) throw e;
    throw new FileReadError('unreadable');
  }

  // Эхний хоосон биш мөр нь толгой.
  const headIdx = data.findIndex((r) => r.some((c) => c != null && String(c).trim() !== ''));
  if (headIdx < 0 || headIdx === data.length - 1) throw new FileReadError('empty');
  const headers = data[headIdx] ?? [];
  return { headers, rows: data.slice(headIdx + 1), firstRowNo: headIdx + 2, sha256 };
}

async function parseCsv(buf: ArrayBuffer): Promise<unknown[][]> {
  const Papa = (await import('papaparse')).default;
  const text = decodeText(buf);
  const res = Papa.parse<unknown[]>(text, { skipEmptyLines: false, delimiter: '' });
  // Сүүлийн хоосон мөрүүдийг хасна.
  const rows = res.data;
  while (rows.length && (rows.at(-1) ?? []).every((c) => String(c ?? '').trim() === '')) rows.pop();
  return rows;
}

/** UTF-8 (BOM-той/гүй). Хуучин Excel-ийн CSV (Windows-1251) бол тэгээр уншина. */
function decodeText(buf: ArrayBuffer): string {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(buf).replace(/^﻿/, '');
  } catch {
    return new TextDecoder('windows-1251').decode(buf);
  }
}

async function digest(buf: ArrayBuffer): Promise<string> {
  const h = await crypto.subtle.digest('SHA-256', buf);
  return Array.from(new Uint8Array(h), (b) => b.toString(16).padStart(2, '0')).join('');
}
