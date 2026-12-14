# Нэгдсэн удирдлагын систем

Олон салбартай худалдааны байгууллагуудын нэгдсэн удирдлага: байгууллага → салбар → бараа, борлуулалт, үлдэгдэл, тайлан. Төлөвлөгөө ба шийдвэрүүд `docs/`-д.

Энэ бол **0-р шатны кодын эхлэл**: monorepo, өгөгдлийн сангийн бүрэн схем (RLS-тэй), имэйлийн кодоор нэвтрэх, байгууллага бүртгэх 4 алхам (брэндийн өнгө, лого), dark/light/систем сэдэв, хоосон хянах самбар.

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

Нэвтрэх код имэйлээр очно; локалд бүх имэйл Mailpit-д: http://127.0.0.1:54324

> Docker image татахад `public.ecr.aws` алдаа өгвөл: `SUPABASE_INTERNAL_IMAGE_REGISTRY=docker.io pnpm db:start`

## Шалгалт

| Тушаал | Юу шалгах |
|---|---|
| `pnpm test` | Vitest: мөнгө, slug, zod схем, брэндийн палитр, redirect хамгаалалт |
| `pnpm check` | Biome (lint+format), дизайн токен ба импортын хил, TypeScript |
| `pnpm db:test` | pgTAP 42: бүх хүснэгтэд RLS, тенант хоорондын хамгаалалт, бүртгэлийн RPC, борлуулалтын RLS |
| `pnpm build` | Production build |
| `pnpm smoke` | Хөтөчгүй HTTP smoke: нэвтрэлт → бүртгэл → самбар → лого (апп 3100 порт дээр) |

## Бүтэц

```
apps/web/            Next.js 16 удирдлагын вэб
  src/app/           маршрут: /login, /onboarding/[step], /[org]/dashboard
  src/features/      auth, organizations (бүртгэл), dashboard, settings (сэдэв)
  src/components/    ui (Button, Input, Card), patterns (FormField, AppShell)
  src/lib/           supabase клиент, брэндийн палитр, сэдэв, алдааны түлхүүр
  src/styles/        tokens.css (light/dark), globals.css (Tailwind 4, зөвхөн семантик токен)
packages/shared/     мөнгө (₮×100), slug, zod схем, Result
supabase/migrations/ 13 migration (49 хүснэгт, RLS, RPC, бүртгэл, лого bucket)
supabase/tests/      pgTAP
docs/                төлөвлөгөө, схем, UX, хяналт, ADR
```

## Энэ эхлэлд гаргасан шийдвэрүүд

- **Нэвтрэлт:** нууц үггүй, имэйлийн 6 оронтой код (Supabase OTP). SMS-ийг gateway сонгосны дараа.
- **Бүртгэл:** алхам бүр DB-д хадгалагдана (`save_onboarding_step`), алгасаж урагшлахгүй. 2-р алхмыг (хууль, татвар) «Дараа бөглөх» боломжтой. Нэг хэрэглэгч дуусаагүй 3-аас олон бүртгэл эхлүүлэхгүй.
- **Эзэмшигч:** бүртгэсэн хүн «Админ» + «Удирдлага» дүр авна; системийн 4 дүрийг байгууллага руу хуулна.
- **Хамгаалалт:** `organizations`-ийн slug, status, onboarding_step, plan-ийг шууд UPDATE хийх боломжгүй (баганын эрх) — зөвхөн RPC-ээр. `auth` нөөцлөгдсөн slug.
- **Брэнд:** өнгийг серверт палитр болгож хадгална; цагаан/бараан дэвсгэр дээр 4.5:1 хүрэхгүй бол гэрэлтэлтийг бага зэрэг өөрчилж хэрэглэгчид мэдэгдэнэ. Лого `public-branding/{org_id}/` (PNG/WebP/JPEG, 2 МБ, SVG хориотой).
- **Фонт:** Inter, өөрийн серверээс (`@fontsource-variable/inter`), Google Fonts руу хүсэлт явахгүй.
- **Маягт:** одоохондоо `useActionState` + серверийн zod. react-hook-form, Radix, Sonner-ийг хэрэгтэй үед нэмнэ.
- **Дараалал:** pgmq байвал migration 5 дараалал үүсгэнэ (ebarimt, aggregates, imports, qpay_check, notifications).

## Дараагийн ажил (1-р шат)

- `apps/worker` (дараалал, И-баримт, QPay) · Playwright e2e · Storybook · CSP nonce · англи хэл
- Салбар, бараа, импорт, борлуулалтын дэлгэцүүд (`docs/01-implementation-phases.md`)
- Баталгаажаагүй: НХАТ хувь, PosAPI 3.0, QPay API, хувийн мэдээллийн хууль (`docs/README.md`)

## Production (таны зөвшөөрлөөр)

1. Supabase төсөл үүсгэх (бүс: хамгийн ойр, жишээ нь Сингапур/Токио). Migration хэрэгжүүлэх хоёр арга:
   - **GitHub integration:** Supabase → Project Settings → Integrations → GitHub, Working directory `.`, «Deploy to production» асаана. Үүний дараа `main` руу push бүрт `supabase/migrations/` дахь шинэ migration автоматаар хэрэгжинэ (асаахаас өмнөх commit-ууд өдөөгдөхгүй — дараагийн push хэрэгтэй).
   - **CLI:** `supabase link --project-ref <ref>` → `supabase db push`
2. Auth → Email template: `supabase/templates/magic_link.html`; Site URL, Redirect URL
3. Vercel (эсвэл өөр) дээр `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, `NEXT_PUBLIC_SITE_URL`
4. `service_role` түлхүүрийг вэбд хэзээ ч бүү өг
