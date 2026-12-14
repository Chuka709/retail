#!/usr/bin/env node
// Дизайн токен ба архитектурын хил (04-frontend-structure §3, §5; CLAUDE.md).
// 1) className-д дурын өнгө (-[#…]) эсвэл px ([12px]) хориотой — зөвхөн семантик токен.
// 2) components/ нь features/-ээс импортлохгүй.
// 3) features/a нь features/b-ийн дотоод файлыг импортлохгүй (зөвхөн app/ нийлүүлнэ).
// 4) SUPABASE_SECRET_KEY-г зөвхөн lib/supabase/admin.ts уншина; admin клиентийг зөвхөн features/*/server/ импортлоно.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';

const ROOT = new URL('../apps/web/src/', import.meta.url).pathname;
const files = [];
(function walk(dir) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p);
    else if (/\.tsx?$/.test(name)) files.push(p);
  }
})(ROOT);

const problems = [];
for (const file of files) {
  const rel = relative(ROOT, file).split(sep).join('/');
  const lines = readFileSync(file, 'utf8').split('\n');
  lines.forEach((line, i) => {
    const at = `${rel}:${i + 1}`;
    if (/-\[#[0-9a-fA-F]{3,8}\]/.test(line)) problems.push(`${at} дурын өнгө (-[#…]); семантик токен ашиглана`);
    if (/\[\d+(\.\d+)?px\]/.test(line)) problems.push(`${at} дурын px утга; spacing/text токен ашиглана`);
    if (/SUPABASE_SECRET_KEY|SUPABASE_SERVICE_ROLE/.test(line) && rel !== 'lib/supabase/admin.ts')
      problems.push(`${at} secret түлхүүрийг зөвхөн lib/supabase/admin.ts уншина`);
    if (/from\s+['"]@\/lib\/supabase\/admin['"]/.test(line) && !/^features\/[^/]+\/server\//.test(rel))
      problems.push(`${at} admin (service_role) клиентийг зөвхөн features/*/server/ ашиглана`);
    const imp = line.match(/from\s+['"]@\/features\/([^/'"]+)(\/[^'"]*)?['"]/);
    if (!imp) return;
    if (rel.startsWith('components/')) problems.push(`${at} components/ нь features/-ээс импортлохгүй`);
    const own = rel.match(/^features\/([^/]+)\//)?.[1];
    if (own && own !== imp[1])
      problems.push(`${at} features/${own} → features/${imp[1]}: feature хооронд шууд импорт хориотой`);
  });
}

if (problems.length) {
  console.error(problems.join('\n'));
  console.error(`\n${problems.length} зөрчил`);
  process.exit(1);
}
console.log(`check-boundaries: ${files.length} файл, зөрчилгүй`);
