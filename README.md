# Нэгдсэн удирдлагын систем

Олон салбартай худалдааны байгууллагуудын нэгдсэн удирдлага: байгууллага → салбар → бараа, борлуулалт, үлдэгдэл, тайлан. Төлөвлөгөө ба шийдвэрүүд `docs/`-д.

Одоогийн төлөв (2026-12-26):

- **1-р шат (1.1–1.8):** нэвтрэлт (Google, имэйл, ажилтны PIN), бүртгэл ба брэнд, салбар ба эрх, каталог, Excel/CSV импорт ба гар оруулга, үлдэгдэл ба тооллого, хянах самбар (~4 сек тутам шинэчлэгдэнэ), хөнгөн POS (`/[org]/pos`: ээлж, бар код ба камер, буцаалт, баримт хэвлэх, Z-тайлан), «Тохиргоо» (НӨАТ, НХАТ, үлдэгдлээр хориглох, API-ийн хязгаар).
- **1.9:** гадны POS-ын API (`POST /api/v1/sales`, `docs/06-pos-api.md`), хүсэлтийн хязгаар, Playwright E2E (хөтөчгүй), k6 ачааллын тестийн скрипт, runbook (`docs/07-runbook.md`).
- **2-р шатны эхлэл:** офлайн касс (каталог төхөөрөмжид, офлайн борлуулалт синк, зөрүүний тайлан; `docs/04 §9`).
- **Хийгдээгүй:** И-баримт, QPay (`apps/worker` — PosAPI эрх, QPay-ийн түлхүүр хэрэгтэй), хөтөч дээрх UI тест. Storybook нэмэгдсэн (UI, POS баримт).

## Шаардлага

- Node.js 26 (`.nvmrc`), `corepack enable` (pnpm 12.29.0 автоматаар)
- Docker (локал Supabase-д)

## Локал ажиллуулах

```bash
corepack enable
pnpm install
pnpm db:start          # Supabase локал: migration + storage bucket автоматаар
```

`pnpm db:start`-ийн гаралтаас `API URL` болон `Publishable key`-г `apps/web/.env.local`-д хуулна (`apps/web/.env.example`-ийг жишээ болгоно):

```bash
NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:54321
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=sb_publishable_...
NEXT_PUBLIC_SITE_URL=http://localhost:3000
```

```bash
pnpm dev               # http://localhost:3000
```

Локалд «Бүртгүүлэх»-ээр имэйл, нууц үгээр данс нээнэ (баталгаажуулах имэйл Mailpit-д: http://127.0.0.1:54324). Ажилтны PIN нэвтрэлтийг турших бол `apps/web/.env.local`-д `SUPABASE_SECRET_KEY`-г `pnpm db:start`-ийн SECRET_KEY-ээс тавина.

> Docker image татахад `public.ecr.aws` алдаа өгвөл: `SUPABASE_INTERNAL_IMAGE_REGISTRY=docker.io pnpm db:start`

## Шалгалт

| Тушаал                                | Юу шалгах                                                                                                                                                                                                                             |
| ------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pnpm test`                           | Vitest: мөнгө, slug, zod схем, брэндийн палитр, redirect хамгаалалт                                                                                                                                                                   |
| `pnpm check`                          | Biome (lint+format), дизайн токен ба импортын хил, TypeScript                                                                                                                                                                         |
| `pnpm db:test`                        | pgTAP (~400): бүх хүснэгтэд RLS, тенант хоорондын хамгаалалт, RPC (бүртгэл, борлуулалт, касс, офлайн синк, API, тохиргоо)                                                                                                             |
| `pnpm build`                          | Production build                                                                                                                                                                                                                      |
| `pnpm --filter @retail/web e2e`       | Playwright E2E (хөтөчгүй): нэвтрэлт, касс (ээлж → борлуулалт → буцаалт → Z), офлайн синк, `/api/v1/sales` (401/201/200/422/429). `supabase start` + `pnpm build` хэрэгтэй, env: локал `NEXT_PUBLIC_SUPABASE_*`, `SUPABASE_SECRET_KEY` |
| `pnpm smoke`                          | Хөтөчгүй HTTP smoke: нэвтрэлт → бүртгэл → самбар → лого (апп 3100 порт дээр)                                                                                                                                                          |
| `pnpm --filter @retail/web storybook` | Компонентын каталог http://localhost:6006 (сэдэв toolbar-аас). Статик: `build-storybook`                                                                                                                                              |
| k6 (`apps/web/load/`)                 | Ачааллын тест: 20 касс зэрэг, гадны POS-ын API, самбар. Зөвхөн локал Supabase; заавар `docs/07-runbook.md` §7                                                                                                                         |

## Бүтэц

```
apps/web/            Next.js 16 удирдлагын вэб
  src/app/           маршрут: /login, /onboarding/[step], /[org]/{dashboard, pos, products, stock, imports, integrations, settings, …}
  src/features/      auth, organizations, branches, access, staff, catalog, imports, stock, dashboard, pos, integrations, settings
  src/app/api/v1/    гадны POS-ын API (API түлхүүрээр)
  public/sw.js       офлайн кассын service worker (зөвхөн POS хуудас)
  e2e/               Playwright (хөтөчгүй)
  load/              k6 ачааллын тест + seed/verify
  src/components/    ui (Button, Input, Card), patterns (FormField, AppShell)
  src/lib/           supabase клиент, брэндийн палитр, сэдэв, алдааны түлхүүр
  src/styles/        tokens.css (light/dark), globals.css (Tailwind 4, зөвхөн семантик токен)
packages/shared/     мөнгө (₮×100), slug, zod схем, Result
supabase/migrations/ migration (49+ хүснэгт, RLS, RPC); шинэ өөрчлөлт бүр шинэ файл
supabase/tests/      pgTAP
docs/                төлөвлөгөө, схем, UX, хяналт, ADR
```

## Энэ эхлэлд гаргасан шийдвэрүүд

- **Нэвтрэлт:** удирдлага, админ — Google эсвэл имэйл + нууц үг (`/login`). Худалдагч, салбарын менежер — админ «Ажилтнууд» хуудсанд нэр + нэвтрэх нэр + PIN үүсгэнэ, ажилтан `/login/pin`-ээр байгууллага + нэр + PIN оруулна, имэйл хэрэггүй. PIN: 5 буруу → 15 мин түгжээ (давтахад 2 дахин уртасна, 24 цаг хүртэл), нэг IP-аас байгууллагад 15 минутад 20 буруу оролдлого. Ажилтны auth данс анх нэвтрэхэд серверт үүснэ (`<id>@staff.invalid`, имэйл илгээгдэхгүй), байгууллага үүсгэж чадахгүй. Имэйлийн 6 оронтой код нь нөөц (`AUTH_EMAIL_OTP=on`, өөрийн SMTP-тэй). SMS-ийг gateway сонгосны дараа.
- **Free plan:** PIN нэвтрэлт Supabase руу 3 хүсэлт (анх удаа 5), амжилттай үед бичилт хийхгүй; realtime, polling байхгүй; proxy зөвхөн `getClaims` (asymmetric JWT түлхүүртэй үед сүлжээ рүү гарахгүй).
- **Бүртгэл:** алхам бүр DB-д хадгалагдана (`save_onboarding_step`), алгасаж урагшлахгүй. 2-р алхмыг (хууль, татвар) «Дараа бөглөх» боломжтой. Нэг хэрэглэгч дуусаагүй 3-аас олон бүртгэл эхлүүлэхгүй.
- **Эзэмшигч:** бүртгэсэн хүн «Админ» + «Удирдлага» дүр авна; системийн 4 дүрийг байгууллага руу хуулна.
- **Хамгаалалт:** `organizations`-ийн slug, status, onboarding_step, plan-ийг шууд UPDATE хийх боломжгүй (баганын эрх) — зөвхөн RPC-ээр. `auth` нөөцлөгдсөн slug.
- **Брэнд:** өнгийг серверт палитр болгож хадгална; цагаан/бараан дэвсгэр дээр 4.5:1 хүрэхгүй бол гэрэлтэлтийг бага зэрэг өөрчилж хэрэглэгчид мэдэгдэнэ. Лого `public-branding/{org_id}/` (PNG/WebP/JPEG, 2 МБ, SVG хориотой).
- **Фонт:** Inter, өөрийн серверээс (`@fontsource-variable/inter`), Google Fonts руу хүсэлт явахгүй.
- **Маягт:** одоохондоо `useActionState` + серверийн zod. react-hook-form, Radix, Sonner-ийг хэрэгтэй үед нэмнэ.
- **Дараалал:** pgmq байвал migration 5 дараалал үүсгэнэ (ebarimt, aggregates, imports, qpay_check, notifications).

## Дараагийн ажил

- 1.9: хөтчийн (UI) e2e, k6-ийг staging/production-тай ижил орчинд ажиллуулах, ашиглалтын туршилт, нөөц сэргээх дасгал (`docs/07-runbook.md`)
- 2-р шат: офлайн касс бодит төхөөрөмж дээр турших, офлайн буцаалт, И-баримт, QPay
- GitHub Actions: төлбөрийн тохиргоо засагдтал CI эхлэхгүй (локал шалгалтаар)
- `apps/worker` (И-баримт, QPay) · Storybook · CSP nonce · англи хэл
- Баталгаажаагүй: НХАТ хувь, PosAPI 3.0, QPay API, хувийн мэдээллийн хууль (`docs/README.md`)
- Татварын хувь байгууллагын `settings`-д: `vat_rate` (анхдагч 0.10), `city_tax_rate` (анхдагч 0)

## Production (таны зөвшөөрлөөр)

1. Supabase төсөл үүсгэх (бүс: хамгийн ойр, жишээ нь Сингапур/Токио). Migration хэрэгжүүлэх хоёр арга:
   - **GitHub integration:** Supabase → Project Settings → Integrations → GitHub, Working directory `.`, «Deploy to production» асаана. Үүний дараа `main` руу push бүрт `supabase/migrations/` дахь шинэ migration автоматаар хэрэгжинэ (асаахаас өмнөх commit-ууд өдөөгдөхгүй — дараагийн push хэрэгтэй).
   - **CLI:** `supabase link --project-ref <ref>` → `supabase db push`
2. Authentication: «Confirm email» унтраах (анхдагч SMTP зөвхөн төслийн багийн гишүүдэд, цагт 2 имэйл явуулдаг); Google provider асаах (Google Cloud-ийн OAuth client, redirect URI `https://<project-ref>.supabase.co/auth/v1/callback`); URL Configuration → Site URL = апп хаяг, Redirect URLs-д `https://<апп хаяг>/**`
3. Vercel (эсвэл өөр) дээр `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, `NEXT_PUBLIC_SITE_URL`, мөн `SUPABASE_SECRET_KEY` (NEXT_PUBLIC угтваргүй, зөвхөн серверт)
4. `service_role`/secret түлхүүрийг клиент код, `NEXT_PUBLIC_*` хувьсагчид хэзээ ч бүү өг
