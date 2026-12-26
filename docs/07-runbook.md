# 07. Runbook — ажиллуулах, гаргах, буцаах, осол

Production-д гаргах (01 §1.9) ба өдөр тутмын ажиллагааны заавар. Энд бичсэн нь репо, Vercel, Supabase-ийн
одоогийн тохиргоонд үндэслэсэн. **«Шалгах»** гэсэн мөрийг эзэмшигч баталгаажуулж бөглөнө.

## 1. Орчин

| Орчин | Хаана | Хэзээ шинэчлэгдэх |
| --- | --- | --- |
| Локал | `pnpm db:start` + `pnpm dev` | — |
| Preview | Vercel, PR-ийн салбар бүрт (`retail-git-<салбар>-…vercel.app`) | PR-д push хийх бүрт |
| Production | Vercel (`main`) + Supabase төсөл | `main` руу merge хийхэд |

- Preview нь **production-ийн Supabase-тэй** холбогддог (тусдаа staging DB байхгүй — шалгах). Preview дээр
  туршихдаа тест байгууллага ашиглана; migration preview-д хэрэгжихгүй, merge хийсний дараа л.
- Vercel-ийн env (Production, Preview, Development гурвуулаа):
  `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, `NEXT_PUBLIC_SITE_URL`,
  `SUPABASE_SECRET_KEY` (зөвхөн сервер; **`NEXT_PUBLIC_` угтвар хэзээ ч бүү**), сонголттой `AUTH_EMAIL_OTP`.
  Эхний хоёр байхгүй бол build унана (`lib/env.ts`); `SUPABASE_SECRET_KEY` байхгүй бол PIN нэвтрэлт ба
  `/api/v1/sales` л ажиллахгүй.

## 2. Гаргах (deploy)

1. PR → локал шалгалт: `pnpm check`, `pnpm test`, `pnpm db:reset && pnpm db:test`, `pnpm build`,
   `pnpm --filter @retail/web e2e` (README). GitHub Actions мөн ажиллана (төлбөрийн тохиргоо хэвийн үед).
2. Vercel preview «Ready» болсныг шалгаж, өөрчлөгдсөн дэлгэцийг preview дээр нээнэ.
3. **Merge-ийг Vercel төслийн эзэмшигчийн GitHub данснаас** хийнэ. Vercel Hobby нь өөр зохиогчтой
   commit-ийг production-д deploy хийхгүй («Git author … must have access»). Тийм болбол Vercel →
   Deployments → хаагдсан deploy → **Redeploy**.
4. Merge хийхэд Supabase-ийн GitHub холболт шинэ migration-ийг production DB-д хэрэгжүүлнэ
   (PR/commit дээрх **«Supabase Preview»** шалгалт). Ногоон болсныг харна.
5. Vercel production deploy «Ready» → гол урсгалыг гараар шалгана: нэвтрэх, самбар, касс (ээлж нээх),
   `/api/v1/sales` түлхүүргүй хүсэлтэд 401.

## 3. Migration

- Дүрэм: өргөтгөх → шилжүүлэх → хасах; нэг PR-д багана устгах, нэр солихгүй; хуучин migration-ийг засахгүй,
  шинэ файл нэмнэ (CLAUDE.md §9). Функцийг өөрчлөхдөө шинэ migration-д `create or replace`.
- **SQL Editor-оор урьдчилж бүү ажиллуул** — merge хийх үеийн автомат хэрэгжүүлэлт «аль хэдийн байна» гэж унана.
- «Supabase Preview» улаан бол:
  1. Шалгалтын логоос алдааг уншина (жишээ нь `tuple concurrently updated` — дахин push хийхэд засагдаж байсан).
  2. Аль migration хэрэгжсэнийг харах: `select version from supabase_migrations.schema_migrations order by 1 desc limit 5;`
  3. Кодын алдаа бол засварыг **шинэ migration**-оор PR болгоно. Хэрэгжээгүй файлыг гараар ажиллуулах нь
     зөвхөн сүүлийн арга; ажиллуулсны дараа `schema_migrations`-д тэр хувилбар бүртгэгдсэн эсэхийг шалгана.
- Эрсдэлтэй migration-ий өмнө нөөц: `supabase db dump --linked -f backup-YYYYMMDD.sql` (өгөгдөл: `--data-only`).

## 4. Буцаах (rollback)

| Юу | Яаж |
| --- | --- |
| Апп (Next.js) | Vercel → Deployments → өмнөх «Ready» deploy → **Instant Rollback** / Promote. Дараа нь кодыг GitHub-д revert PR-ээр |
| DB-ийн функц | Өмнөх хувилбарын `create or replace`-ийг **шинэ migration**-оор (down migration байхгүй) |
| DB-ийн хүснэгт, багана | Устгахгүй. Шинэ багана ашиглахаа зогсоож, дараагийн PR-д «хасах» алхам |
| Санхүүгийн мөр (борлуулалт, төлбөр, хөдөлгөөн) | Устгах, засахгүй — буцаалт, хүчингүй болголтоор (CLAUDE.md §4) |

Апп-ыг буцаахад DB шинэ хэвээр үлддэг тул migration нь хуучин кодтой нийцтэй байх ёстой (өргөтгөх → … дүрэм).

## 5. Осол

Эхлээд: **хэнд, юу, хэзээнээс** (бүх байгууллага уу, нэг салбар уу), сүүлийн deploy/migration хэзээ болсон.
Логууд: Vercel → Logs (функц, 5xx), Supabase → Logs (API, Postgres, Auth). Хувийн мэдээллийг (утас, имэйл,
ТТД) мессеж, тасалбарт бүү хуул (CLAUDE.md §12).

| Шинж | Шалгах | Арга |
| --- | --- | --- |
| Хэн ч нэвтэрч чадахгүй | Vercel env, Supabase Auth лог, Supabase-ийн статус | Env-ийг засаад Redeploy; хамгийн сүүлийн deploy-оос болсон бол Instant Rollback |
| Касс зарж чадахгүй | Ээлж нээлттэй эсэх, үүргийн эрх (Эрх → Үүргүүд), «Тохиргоо»-д үлдэгдлээр хориглох эсэх | Интернэт тасарсан бол касс офлайнаар үргэлжлүүлнэ (docs/04 §9) |
| Офлайн борлуулалт илгээгдэхгүй | Касс дээрх «сервер хүлээж авсангүй» жагсаалт, алдааны шалтгаан | Эрх/тохиргоог засаад «Дахин илгээх». Төхөөрөмжийн хөтчийн өгөгдлийг **бүү цэвэрлэ** — дараалал устна |
| Үлдэгдэл хасах | Касс → «Офлайн тайлан» | Тооллогоор засна |
| Гадны POS 401 | Түлхүүр хүчингүй болсон эсэх («Интеграци») | Шинэ түлхүүр үүсгэж POS-д тавина |
| Гадны POS 429 | «Тохиргоо» → API-ийн минутын хязгаар | Хязгаарыг өсгөх эсвэл POS-ын илгээх хурдыг бууруулах |
| Самбар хоцорч байна | `cron.job_run_details` дахь `retail-aggregates` (минут тутам) | Cron зогссон бол `select app.drain_aggregates();` гараар, шалтгааныг Postgres логоос |
| «Supabase Preview» улаан | §3 | — |

Түлхүүр алдагдсан бол:
- `SUPABASE_SECRET_KEY`: Supabase → API Keys → шинэ secret түлхүүр → Vercel env → Redeploy → хуучныг устгах.
- Гадны POS-ын түлхүүр: «Интеграци» → «Хүчингүй болгох» (шууд үйлчилнэ), шинийг үүсгэнэ.

## 6. Нөөц ба сэргээх

- Зорилт (03 §9): RPO 5 мин, RTO 4 цаг, сар бүр сэргээх дасгал.
- Supabase-ийн төлөвлөгөө, өдөр тутмын нөөц, PITR асаалттай эсэх — **шалгах** (Pro + PITR-гүйгээр RPO 5 мин
  хүрэхгүй).
- Сэргээх дасгал: нөөцийг тусдаа (шинэ) Supabase төсөлд сэргээж, нэг байгууллагын борлуулалт, үлдэгдлийн
  нийлбэрийг production-той тулгана. Хугацааг тэмдэглэнэ.

## 7. Ачааллын тест (k6)

`apps/web/load/` — зөвхөн **локал** Supabase дээр (скрипт өөр хаягийг хүлээж авахгүй).

```bash
pnpm db:start && pnpm build && pnpm --filter @retail/web start -p 3100 &   # api-sales-д апп хэрэгтэй
export NEXT_PUBLIC_SUPABASE_URL=… NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=… SUPABASE_SECRET_KEY=…
node apps/web/load/seed.mjs                       # 20 касс (ээлж нээлттэй), бараа, API түлхүүр → load/.fixture.json
k6 run apps/web/load/k6/pos-checkout.js           # 20 касс зэрэг нэг бараа, p95 < 500 мс
node apps/web/load/verify.mjs                     # үлдэгдэл = эхний − зарагдсан (зөрөх ёсгүй)
k6 run -e RATE=20 apps/web/load/k6/api-sales.js   # гадны POS, p95 < 800 мс
k6 run -e VUS=50 apps/web/load/k6/dashboard.js    # 50 менежер самбар нээлттэй
```

`verify.mjs` нь бүх скриптийн борлуулалтыг (1 ширхэг тус бүр) тоолдог тул дараалан ажиллуулсны дараа ч ажиллана.

Docker-оор: `docker run --rm --network host -v $PWD/apps/web/load:/load -w /load/k6 grafana/k6 run pos-checkout.js`.

### Үр дүн (2026-12-26, локал: 4 CPU, 15 ГБ, Supabase локал стек, k6 v2.4.0)

| Тест | Ачаалал | p95 | Алдаа | Тайлбар |
| --- | --- | --- | --- | --- |
| `pos-checkout.js` | 20 касс зэрэг, 60 сек | 120 мс | 0% | 20 960 баримт (~349/сек); үлдэгдэл зөрөөгүй (`verify.mjs`) |
| `api-sales.js` | 20 → 50 хүсэлт/сек, 60 сек тус бүр | 14 мс / 11 мс | 0% | 4 201 баримт, бүгд 201 |
| `dashboard.js` | 50 менежер, 4 сек тутам | хувилбар 32 мс, самбар 30 мс | 0% | ~25 000 баримттай байгууллага |

Сүлжээний хоцрогдол (Монгол → Supabase-ийн бүс, ~80–150 мс) ба Supabase-ийн төлөвлөгөөний CPU-г тооцоогүй.
Production-тай ижил орчинд (тусдаа Supabase төсөл) дахин ажиллуулж баталгаажуулна.

## 8. Хариуцагч

| Үүрэг | Хэн |
| --- | --- |
| Vercel, GitHub (merge) эзэмшигч | бөглөх |
| Supabase төслийн эзэмшигч | бөглөх |
| Пилот байгууллагатай холбогдох | бөглөх |
