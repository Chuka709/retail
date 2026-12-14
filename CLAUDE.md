# CLAUDE.md — репозиторийн үндсэн дүрэм

## Төсөл

Олон салбартай худалдааны нэгдсэн удирдлагын систем. Баримтууд: `docs/` (01 үе шат, 02 технологи, 03 DB, 04 фронтэнд, 05 UX, glossary, adr, reviews).

## Бүтэц

- `apps/web` — Next.js 16 (App Router), удирдлагын вэб. `src/app` маршрут, `src/features/*` бизнес хэсэг, `src/components` ерөнхий UI, `src/lib` туслах.
- `packages/shared` — мөнгө, slug, zod схем, Result төрөл (вэб болон дараа нь worker хуваалцана).
- `supabase/` — migration (нэг эх сурвалж), pgTAP тест, имэйлийн загвар, `config.jsonc`.
- `apps/worker` — 1-р шатанд нэмнэ (дараалал, И-баримт, QPay). Одоогоор байхгүй.

## Тушаалууд

- `pnpm dev` · `pnpm build` · `pnpm test` (Vitest) · `pnpm check` (Biome + токен/импортын хил + tsc)
- `pnpm db:start` · `pnpm db:reset` · `pnpm db:test` (pgTAP) · `pnpm db:types`
- `pnpm smoke` — локал HTTP smoke (апп `pnpm --filter @retail/web start -p 3100` дээр ажиллаж байхад)

## Заавал мөрдөх

1. Шинэ хүснэгт: `organization_id`, `unique (organization_id, id)`, хүүхдэд нийлмэл FK, RLS асаах, pgTAP тенантын тест. RLS-гүй хүснэгт `supabase/tests/00_rls_enabled` тестийг унагана.
2. Олон хүснэгтэд хүрдэг, мөнгө эсвэл үлдэгдэлтэй холбоотой бичилт → зөвхөн security definer RPC (`set search_path = ''`, эрх шалгалт эхэнд). Server Action-д бизнесийн дүрэм бичихгүй.
3. Мөнгө: DB `numeric(14,2)`, клиент бүхэл тоо (₮ × 100) `@retail/shared/money`. `float`, `Number()` тооцоо хориотой.
4. Санхүүгийн мөрийг устгахгүй, засахгүй — буцаалт, хүчингүй болголтоор. Бусад нь `archived_at`.
5. Компонент зөвхөн semantic токен (`bg-surface`, `text-muted`). Дурын утга (`bg-[#…]`, `text-[13px]`), primitive өнгө (`blue-500`) хориотой — Tailwind-ийн анхдагч өнгийг `globals.css`-д устгасан, `scripts/check-boundaries.mjs` шалгана.
6. Хэрэглэгчид харагдах текст `apps/web/src/i18n/messages/*.json`-д; нэр томьёо `docs/glossary.md`-тэй нийцнэ. DB-ийн алдааг `hint` түлхүүрээр (`errors.*`) орчуулна.
7. `features/x` бусад feature-ийн дотоод файлыг импортлохгүй; `components/` нь `features/`-ээс импортлохгүй. Нийтийн API: `index.ts` (клиент), `server.ts` (сервер). `server/*` файл `import 'server-only'`.
8. Шинэ дэлгэц: light/dark × бүх төлөв + хоосон төлөв («Өгөгдөл ирээгүй» ≠ 0₮). Storybook 1-р шатанд нэмнэ.
9. Migration: өргөтгөх → шилжүүлэх → хасах. Нэг PR-д багана устгах, нэр солихгүй. Хуучин migration-ийг засахгүй, шинийг нэмнэ.
10. Шинэ сан нэмэхээс өмнө `docs/02-tech-stack.md`-ийн дүрмийг шалгаж, тэнд бичнэ. pnpm-ийн `minimumReleaseAge`-ийг тойрохгүй.
11. Нууц (`service_role`, QPay, PosAPI) зөвхөн `apps/worker` болон серверийн env-д. Web клиентэд (`NEXT_PUBLIC_*`) хэзээ ч. Вэб апп дотор `SUPABASE_SECRET_KEY`-г зөвхөн `lib/supabase/admin.ts` (`server-only`) уншина, ашиглах нь зөвхөн `features/*/server/` (одоогоор PIN нэвтрэлт) — `check-boundaries` шалгана.
12. Лог, алдаанд хувийн мэдээлэл (утас, имэйл, ТТД) бичихгүй.
13. Брэндийн өнгө `<style>`-д зөвхөн `brandCss()`-ээр (шалгасан hex). Лого `public-branding/{org_id}/…`, SVG хориотой.

## Хийхгүй

ORM, Redux, CSS-in-JS, next-themes, exceljs/xlsx, Edge Function, тусдаа backend сервис — шалтгааныг `docs/adr/README.md`-аас.
