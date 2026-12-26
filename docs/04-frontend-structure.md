# 04. Фронтэндийн бүтэц

> Технологийн хувилбарууд `02-tech-stack.md`-д. Энэ баримт кодын байрлал, маршрут, өгөгдлийн урсгал, дизайны токен, сэдвийг (light/dark) тодорхойлно.
> Анхны төлөвлөгөөнөөс юу өөрчлөгдсөнийг `reviews/02-frontend-review.md`-аас харна уу.

## 1. Репозиторийн бүтэц

pnpm workspace (Turborepo хэрэггүй — хоёрхон апп):

```
retail/
├─ apps/
│  ├─ web/                 Next.js 16: удирдлагын хэсэг + POS (PWA) + супер админ
│  └─ worker/              Node 26: pgmq ажилчин (И-баримт, QPay, импорт, нэгтгэл)
├─ packages/
│  └─ shared/              Хоёуланд хэрэгтэй цэвэр TS: zod схем, мөнгө, огноо, хайлтын галиг, алдааны код
├─ supabase/
│  ├─ migrations/          sql/schema.sql-ээс хуваасан migration-ууд
│  ├─ tests/               pgTAP
│  └─ seed.sql             Хөгжүүлэлтийн өгөгдөл (2 байгууллага, 4 үүрэг, 500 бараа)
├─ docs/                   Энэ баримтууд, ADR, glossary
├─ CLAUDE.md               Кодын дүрэм (03-lead-review-д)
└─ biome.json, tsconfig.base.json, .github/workflows/
```

`packages/shared` бол хамгийн чухал багц: **Server Action, POS-ын офлайн сагс, ажилчин, импорт** — бүгд ижил zod схем, ижил мөнгөний тооцоо, ижил галигийг ашиглана. Postgres-ийн `app.search_norm` ба `shared/search.ts` хоёр нэг тест өгөгдлөөр шалгагдана.

## 2. `apps/web` хавтасны бүтэц

```
apps/web/src/
├─ app/                              ЗӨВХӨН маршрут: page/layout/loading/error. Логик энд бичигдэхгүй.
│  ├─ (auth)/
│  │  ├─ login/page.tsx              Утас/имэйл + OTP; байгууллагын лого ?org=slug үед
│  │  ├─ invite/[token]/page.tsx
│  │  └─ layout.tsx
│  ├─ onboarding/
│  │  ├─ [step]/page.tsx             1 Үндсэн · 2 Хууль/татвар · 3 Холбоо барих · 4 Брэнд · (5) Дууслаа
│  │  └─ layout.tsx                  Алхамын заагч, явцыг DB-д хадгалж үргэлжлүүлнэ
│  ├─ admin/                          Супер админ (platform_admins)
│  │  ├─ organizations/page.tsx, [id]/page.tsx
│  │  ├─ support/page.tsx             Дэмжлэгийн сешн нээх (шалтгаан, хугацаа)
│  │  └─ layout.tsx
│  ├─ [org]/                          Байгууллагын хэсэг; slug-аар
│  │  ├─ layout.tsx                   Брэндийн CSS хувьсагч, гишүүнчлэл/эрх ачаалах, sidebar
│  │  ├─ page.tsx                     → /[org]/dashboard руу
│  │  ├─ dashboard/page.tsx
│  │  ├─ sales/page.tsx, [saleId]/page.tsx
│  │  ├─ products/page.tsx, new/page.tsx, [productId]/page.tsx
│  │  ├─ stock/page.tsx, stocktakes/page.tsx, stocktakes/[id]/page.tsx
│  │  ├─ imports/page.tsx, new/page.tsx, [batchId]/page.tsx   (тааруулах → урьдчилан харах → батлах)
│  │  ├─ branches/page.tsx, new/page.tsx, [branchId]/page.tsx
│  │  ├─ reports/[report]/page.tsx
│  │  ├─ approvals/page.tsx
│  │  └─ settings/
│  │     ├─ general/ brand/ members/ roles/ devices/ integrations/ billing/
│  │     └─ layout.tsx
│  ├─ pos/
│  │  └─ [org]/[branch]/              Бүтэн дэлгэцийн касс (PWA, офлайн)
│  │     ├─ layout.tsx                Sidebar-гүй; service worker scope /pos
│  │     ├─ page.tsx                  Борлуулалт
│  │     ├─ shift/page.tsx            Ээлж нээх/хаах
│  │     └─ history/page.tsx          Өнөөдрийн баримт, буцаалт
│  ├─ api/
│  │  ├─ v1/[...route]/route.ts       Гадны POS-ын API push (Hono 4 адаптер), API түлхүүрээр
│  │  └─ webhooks/qpay/route.ts       QPay callback → pgmq; шийдвэр гаргахгүй
│  ├─ layout.tsx                      html lang="mn", фонт, сэдвийн класс (cookie-оос)
│  ├─ global-error.tsx, not-found.tsx
│  └─ manifest.ts                     POS-ын PWA manifest
├─ features/                          Домэйн бүрийн бүх зүйл нэг дор
│  ├─ organizations/  branches/  members/  catalog/  pricing/  stock/  sales/
│  ├─ imports/  dashboard/  reports/  approvals/  pos/  settings/  platform-admin/
│  │   (нэг feature доторх бүтэц:)
│  │   ├─ components/        Зөвхөн энэ domain-ий UI
│  │   ├─ server/queries.ts  RSC-ийн унших функц ('server-only')
│  │   ├─ server/actions.ts  Server Action ('use server'), zod → RPC/CRUD → revalidateTag
│  │   ├─ schemas.ts         packages/shared-аас re-export + UI-д зориулсан нэмэлт
│  │   └─ index.ts           Гадагш нээх цорын ганц хаалга
├─ components/
│  ├─ ui/                    shadcn-ээс хуулсан, бидний эзэмшдэг primitive (Button, Input, Dialog, Sheet, Select…)
│  └─ patterns/              Домэйнгүй давтагддаг загвар:
│                            PageHeader, DataTable, FilterBar, EmptyState, ErrorState, StatCard, Money, DateText,
│                            FormField, MoneyInput, PhoneInput, ConfirmDialog, CommandPalette, Kbd, AppShell
├─ lib/
│  ├─ supabase/ server.ts (RSC/Action), browser.ts, proxy.ts (сешн сэргээх)
│  ├─ auth/ require-member.ts, require-permission.ts
│  ├─ brand/ palette.ts (culori: hex → OKLCH 50–950, контраст засвар)
│  ├─ format/ money.ts, date.ts, number.ts, phone.ts
│  ├─ url-state/ parsers.ts (nuqs: шүүлтүүр, эрэмбэ, хуудас)
│  └─ telemetry/ sentry.ts, web-vitals.ts
├─ i18n/ messages/mn.json, en.json; request.ts
├─ styles/ tokens.css, globals.css, print.css (58/80 мм баримт)
└─ proxy.ts                   Next 16-ийн proxy (хуучин middleware): Supabase сешн сэргээх, CSP nonce. DB асуулга хийхгүй.
```

### Импортын хил (Biome `noRestrictedImports`)
- `app/` → `features/*/index.ts`, `components/*`, `lib/*` л импортлоно.
- `features/a` → `features/b`-ийн дотоод файлыг импортлохгүй; хэрэгтэй бол `features/b/index.ts`-ээс.
- `components/` → `features/`-ийг импортлохгүй.
- `server/*` файлууд `import 'server-only'`-оор эхэлнэ; клиент компонент тэднийг импортловол build алдаа.

## 3. Маршрут, хандалт

- **Байгууллага URL-ийн замаар** (`/nomin/dashboard`), дэд домэйноор биш: нэг cookie, нэг SSL, локал хөгжүүлэлт энгийн. Өөрийн домэйн (pos.nomin.mn) 4-р шатанд.
- `[org]/layout.tsx` нь slug-аар байгууллага + гишүүнчлэл + эрхийн жагсаалтыг **нэг RPC**-ээр (`get_session_context(slug)`) ачаалж, React `cache()`-д хадгална. Гишүүн биш бол 404 (байгууллага байгаа эсэхийг ч задруулахгүй).
- Хуудас бүр `requirePermission('catalog.manage')` гэх мэт дуудна; sidebar эрхгүй цэсийг харуулахгүй. **Жинхэнэ хамгаалалт нь RLS/RPC**; UI-ийн шалгалт зөвхөн тав тухын төлөө.
- Олон байгууллагатай хэрэглэгч: дээд буланд байгууллага солигч; сүүлд нээснийг cookie-д.
- Дэмжлэгийн горимд бүх хуудасны дээр шар баннер: «Дэмжлэгийн горим · {админ} · {хугацаа дуусах} · Гарах».

## 4. Өгөгдлийн урсгал

| Хэрэгцээ | Арга |
|---|---|
| Хуудас ачаалах | **RSC** → `features/*/server/queries.ts` → хэрэглэгчийн JWT-тэй Supabase клиент (RLS ажиллана). Анхдагч арга. |
| Өөрчлөх | **Server Action** → zod (shared схем) → RPC эсвэл CRUD → `revalidateTag('org:{id}:products')`. Үр дүн `Result<T>` = `{ok:true,data}` \| `{ok:false, code, message, fieldErrors}`. Exception шидэхгүй. |
| URL-д хадгалах төлөв | **nuqs**: шүүлтүүр, эрэмбэ, хуудас, сонгосон таб, огнооны муж. Холбоосоор хуваалцахад яг ижил харагдана. |
| Клиентийн дахин ачаалал | **TanStack Query** зөвхөн 4 газар: дашбоардын шууд шинэчлэл, импортын явц, POS, хайлтын autocomplete. Бусад газар RSC + `router.refresh()`. |
| Клиентийн түр төлөв | **zustand** зөвхөн POS-ын сагс. Бусад нь `useState`/URL. |
| Realtime | Дашбоардад private channel; дохио ирэхэд 5 сек тутамд нэгээс илүүгүй дахин ачаална. |
| Next 16 кэш | Брэнд, ангилал, нэгж зэрэг ховор өөрчлөгддөгийг `'use cache'` + `cacheTag('org:{id}:branding')`. Борлуулалт, үлдэгдэл кэшлэхгүй. |

Мөнгө клиентэд: тооцоолох бүх газар (POS сагс, импортын урьдчилан харах) **бүхэл мөнгө = ₮ × 100** (`packages/shared/money.ts`); float хэрэглэхгүй. Харуулахдаа л форматлана.

## 5. Дизайны токен ба сэдэв

### 5.1 Токены давхарга (`styles/tokens.css`, Tailwind 4 `@theme`)
1. **Анхдагч утга (primitive):** `--neutral-50…950`, `--brand-50…950` (байгууллагаас), `--green/amber/red/blue-…` (семантик, брэндээс хамаарахгүй).
2. **Утгын (semantic) токен** — компонент ЗӨВХӨН эдгээрийг ашиглана:
   `--bg`, `--surface`, `--surface-raised`, `--surface-sunken`, `--border`, `--border-strong`,
   `--text`, `--text-muted`, `--text-subtle`, `--primary`, `--primary-hover`, `--primary-fg`,
   `--focus-ring`, `--success`, `--warning`, `--danger`, `--info` (+ `-bg`, `-fg` хос).
3. **Хэмжээ:** зай 4·8·12·16·24·32·48; үсгийн хэмжээ 12·13·14·16·20·24·30; мөрийн өндөр 36 (нягт) / 44 (энгийн); radius 6 (оролт, товч) / 8 (карт, цонх); сүүдэр 3; хөдөлгөөн 120/160/200 мс.

Biome-д дүрэм: `bg-[#…]`, `text-[13px]` гэх мэт дурын утга, `blue-500` гэх мэт primitive класс компонент дотор хориотой (зөвхөн semantic). Энэ нь «AI хийсэн мэт» эмх замбараагүй өнгө, хэмжээнээс хамгаална.

### 5.2 Light / Dark / System — анивчихгүй
- Хэрэглэгчийн сонголт `profiles.theme` + cookie `theme`. Root layout cookie-г уншиж `<html data-theme="light|dark|system">` болгон **серверээс** рендерлэнэ.
- `system` үед CSS: `@media (prefers-color-scheme: dark) { :root[data-theme="system"] { …dark токенууд… } }` — JavaScript шаардлагагүй тул эхний зурагт л зөв өнгөтэй. `next-themes` сан хэрэггүй.
- Dark нь урвуу биш: гадаргуу `neutral-950 → 900 → 850` гэх мэт гэрэлтэх шатлалтай, сүүдрийн оронд хүрээ, брэнд `~400` шат, текст 100% цагаан биш (`neutral-100`).

### 5.3 Байгууллагын брэнд
- `lib/brand/palette.ts`: үндсэн өнгө (hex) → culori-гоор OKLCH-д → 11 шат (50–950), гэрэлтэлтийг тогтмол муруйгаар, chroma-г хязгаарлана (хэт тод өнгийг зөөлрүүлнэ).
- Light-д `--primary` = 600 шат, dark-д 400. Цагаан/хар текстийн контраст **4.5:1-ээс бага бол гэрэлтэлтийг алхам алхмаар өөрчилж** хүрэх хүртэл засна; бүр болохгүй бол саармаг өнгө рүү буцаж, брэнд хуудсанд «Таны өнгийг уншигдахуйц болгож бага зэрэг өөрчиллөө» гэж харуулна.
- Тооцоог **серверт** нэг удаа (брэнд хадгалахад) хийж `branding.palette`-д хадгална; `[org]/layout.tsx` `<style>`-д `:root{--brand-50:…}` бичнэ. Утгыг зөвхөн тооцоолсон OKLCH тооноос үүсгэх тул XSS боломжгүй.
- Семантик өнгө (амжилт, анхааруулга, алдаа) брэндээс **хэзээ ч** үүсэхгүй. Брэнд улаан байлаа ч «Алдаа» өөр улаан.
- Лого: light, dark хувилбар; dark лого байхгүй бол light логог цагаан дэвсгэртэй жижиг хүрээнд.

### 5.4 Фонт, дүрс
- Inter (variable, `latin` + `cyrillic` дэд олонлог) `next/font`-оор өөрийн серверээс. «Ө, Ү»-г 12–30 хэмжээнд шалгасан байх (0-р шатны Figma).
- Тоо бүхий газар `font-variant-numeric: tabular-nums` (`.num` класс, `Money` компонент автоматаар).
- lucide-react, 16 (хүснэгт, товч) / 20 (навигаци). Дүрсгүй товч анхдагч; дүрс зөвхөн танигдахуйц үйлдэлд.

## 6. Гол загварууд (components/patterns)

| Загвар | Шийдвэр |
|---|---|
| `AppShell` | Зүүн sidebar (240 → 56 хумигдана), дээд мөрөнд байгууллага солигч, салбар сонгогч, Ctrl+K, мэдэгдэл, профайл. 1024 px-ээс доош sidebar Sheet болно. |
| `PageHeader` | Гарчиг + 1 үндсэн үйлдэл + «…» цэс. Нэг хуудсанд нэг л primary товч. |
| `DataTable` | TanStack Table 9-ийг **өөрийн wrapper-аар** (сан солигдоход нэг газар засна). Анхдагч нь **серверийн** хуудаслалт/эрэмбэ/шүүлтүүр (URL-д). Клиент virtualization зөвхөн POS-ын барааны жагсаалт, импортын урьдчилан харахад. Багана нуух/харуулах тохиргоо хэрэглэгч бүрт. Наалттай толгой, сонгосон мөрийн бөөн үйлдэл, Ctrl+клик олон сонголт. |
| `FilterBar` | Хайлт (300 мс debounce) + 3 хүртэл харагдах шүүлтүүр + «Бусад шүүлтүүр». Идэвхтэй шүүлтүүр chip-ээр, нэг дарж арилгана. |
| `EmptyState` | 3 төрөл: анх удаа (юу хийхийг заана + үйлдэл), шүүлтүүрт таарсангүй (шүүлтүүр арилгах), эрхгүй. Зураг чимэглэлгүй. |
| `ErrorState` | Юу болсон, яах вэ, «Дахин оролдох». Техникийн кодыг жижгээр (дэмжлэгт хэлэхэд). |
| `FormField` | Label дээр, тайлбар доор, алдаа улаанаар + дүрс (зөвхөн өнгөөр биш). Заавал талбарыг одоор биш, заавал бус талбарыг «(заавал биш)» гэж. |
| `MoneyInput` | «12 500» гэж бичихэд «12,500₮», буруу тэмдэгтийг хүлээж авахгүй, бүхэл мөнгөөр утга буцаана. |
| `PhoneInput` | +976 тогтмол, 8 оронтой. |
| `CommandPalette` | cmdk: хуудас руу очих, бараа/салбар/баримт хайх, «Шинэ бараа» гэх мэт үйлдэл. Эрхгүй үйлдэл харагдахгүй. |
| `StatCard` | Утга, өмнөх үетэй харьцуулалт (сум + өнгө + тоо, зөвхөн өнгөөр биш), сүүлд шинэчлэгдсэн цаг. Өгөгдөл ирээгүй бол 0 биш «Өгөгдөл ирээгүй» төлөв. |
| `DataFreshness` | «Шинэчлэгдсэн 14:32» / «Сүүлийн өгөгдөл: өчигдөр 23:00» — эх сурвалж бүрийн `last_synced_at`-аас. |
| `OnboardingChecklist` | Шинэ байгууллагын эхлэлийн 5 алхам; хоосон дашбоардын оронд. |

## 7. Маягт

- RHF + `@hookform/resolvers/zod`, схем нь Server Action-тай **ижил**. Клиент blur үед, сервер илгээхэд дахин шалгана. Серверийн `fieldErrors`-ийг талбар руу буцааж тавина.
- Урт маягт (бараа, байгууллагын бүртгэл): ноорог 2 сек тутам localStorage-д (`draft:{org}:{form}`), буцаж ороход «Хадгалаагүй ноорог байна — Үргэлжлүүлэх / Устгах». Хадгалаагүй өөрчлөлттэй гарахад баталгаажуулах.
- Илгээх товч ачаалж байхад идэвхгүй + spinner; давхар дарахаас хамгаална.
- Бараа нэмэх маягт: 1 хувилбартай энгийн горим анхдагч; «Өнгө, размер нэмэх» дарахад хувилбарын хүснэгт гарна.

## 8. Газрын зураг, график

- MapLibre 6 — `next/dynamic(…, {ssr:false})`, зөвхөн дашбоардын газрын зураг, салбарын маягтад ачаална. Салбарын маягт (1.3) шууд `maplibre-gl` ашиглана (`features/branches/components/location-map.tsx`); wrapper-ийг дашбоардын газрын зурагт нэмнэ.
- MapLibre 6 bundler дотор worker-оо өөрөө олдоггүй: `setWorkerUrl(new URL('maplibre-gl/dist/maplibre-gl-worker.mjs', import.meta.url).toString())` заавал (үгүй бол газрын зураг хар/хоосон).
- CSP нэмэх үед: `connect-src https://tiles.openfreemap.org`, `worker-src 'self'` (worker өөрийн домэйноос), `img-src blob: data:`.
- Хэв маяг OpenFreeMap (light/dark 2 хэв маяг), тасарвал Storage дахь PMTiles.
- Хаяг хайх (geocoding) үнэгүй найдвартай эх байхгүй тул салбарын байршлыг: (1) газрын зураг дээр дарж тавих, (2) Google Maps-ийн холбоос буулгахад координатыг задлах, (3) координат шууд бичих.
- recharts 3 — dynamic import. Өнгө нь semantic токен; цуврал 6-аас олон бол «Бусад»-д нэгтгэнэ.

## 9. POS (офлайн PWA)

Одоогийн хэрэгжүүлэлт (2-р шатны эхлэл):

```
features/pos/
├─ lib/offline-db.ts   IndexedDB (сангүй): catalog (салбар бүрийн бараа, бар код, үнэ, баримтын толгой), queue
├─ lib/offline.ts      каталогоос хайх, офлайн баримтын дугаар (S01-K1-X…), дараалал, офлайн баримт
├─ components/offline-bar.tsx     онлайн/офлайн төлөв, каталог 5 мин тутам, синк (online үйл явдал + 30 сек), алдаа
├─ components/offline-report.tsx  синк хийгдсэн офлайн борлуулалт, хасах үлдэгдэлтэй бараа (pos_offline_report)
└─ components/sale-panel.tsx      интернэтгүй үед бар код, хайлт каталогоос; төлбөр → queue, баримт шууд
public/sw.js           зөвхөн `/{байгууллага}/pos` хуудас (сүлжээ эхлээд) ба `/_next/static` (кэш эхлээд)
```
- **Ээлжийг онлайн нээнэ.** Дараа нь интернэт тасарсан ч борлуулалт хийнэ. Ээлж хаах, буцаалт, касс солих онлайн үед л.
- Борлуулалтын id төхөөрөмж дээр (UUID) үүснэ → `pos_sync_sale` идемпотент: хариу ирээгүй хүсэлтийг дахин илгээхэд давхардахгүй.
- Офлайн борлуулалтыг үлдэгдлээр **хориглохгүй** (бараа аль хэдийн гарсан); хасах болсон үлдэгдлийг синкийн хариу ба «Офлайн тайлан»-д харуулж, тооллогоор засна. Онлайн кассын `record_sale` нь `offline` тугийг хасдаг.
- Хөнгөлөлтийн эрх, хязгаарыг синк хийхэд сервер шалгана; татгалзсан борлуулалт төхөөрөмж дээр алдаатай үлдэж, «Дахин илгээх» товчтой.
- Офлайн баримтад НӨАТ-ын мөр байхгүй, «интернэт орсны дараа бүртгэгдэнэ» гэсэн тайлбартай. Серверийн НӨАТ синкийн үед тооцогдоно.
- Хуудас ачаалагдах бүрт (ээлж өөрчлөгдөхөд) POS хуудас, түүний JS-ийг service worker-т кэшлүүлнэ → интернэтгүй үед дахин ачаалж болно. Гарсан хэрэглэгчийн кэшлэсэн хуудсыг устгана, борлуулалтын дараалал хадгалагдана.
- Service worker зөвхөн production build-д бүртгэгдэнэ (dev-д статик файл кэшлэхгүй).
- `navigator.storage.persist()` хүсэлт.

Цаашид (анхны төлөвлөгөөнөөс үлдсэн): dexie/serwist руу шилжих эсэх, каталогийн зөвхөн өөрчлөлтийг татах (`updated_at > сүүлийн`), офлайн буцаалт, гарын товчлол (F2 хайлт, F4 хөнгөлөлт, F9 төлбөр), бүтэн дэлгэцийн `[org]/[branch]` касс.
- **Офлайн үед кассир солих боломжгүй** (PIN-ийн hash-ийг төхөөрөмжид хадгалахгүй). Нэвтэрсэн кассир үргэлжлүүлнэ.
- Баримт хэвлэх: `print.css` 58/80 мм, `window.print()`; И-баримтын QR, сугалааны дугаар (ирсэн бол), «Баримт илгээгдэж байна» (офлайн).

## 10. Олон хэл, формат

- next-intl, `mn` анхдагч, `en` хоёрдогч. Мессеж namespace-ээр (`catalog.json` гэх мэт), ICU олон тоо.
- Формат нэг газар `lib/format`: `12,500₮`, `1.2 сая₮`, `2026.12.14`, `14:30`, `+976 9911 2233`. `Intl`-ийн `mn` локалын таслал зөрж болзошгүй тул өөрийн функц, тестээр бэхэлнэ.
- Хэрэглэгчид харагдах текст кодонд шууд бичигдэхгүй (Biome-ийн дүрэм + review).

## 11. Алдаа, ачаалал

- Сегмент бүр `loading.tsx` — тухайн хуудасны бүтэцтэй ижил skeleton (spinner биш).
- Дашбоардын widget бүр өөрийн `<Suspense>` + `ErrorBoundary`: нэг widget унахад бусад нь харагдана.
- `error.tsx` бүр «Дахин оролдох» + Sentry-ийн event ID.
- Toast (sonner) зөвхөн цаана дууссан үйлдэлд («Импорт дууслаа») болон архивлахын «Буцаах»-д. Маягтын алдаа талбар дээр, toast биш.
- RPC-ийн алдаа `hint`-д тогтвортой түлхүүртэй (`sale.stock_insufficient`); `lib/errors.ts` түлхүүрийг i18n мессеж рүү хөрвүүлнэ. DB-ийн монгол текстийг шууд харуулахгүй.

## 11б. Утсан дээрх дашбоард

Удирдлага голдуу утсаар хардаг тул дашбоард **утсанд эхэлж** зохиогдоно: KPI 2×2, салбарын ранк жагсаалт (газрын зураг таб-д), анхааруулга дээд хэсэгт, хэвтээ гүйлгэлтгүй. Бусад удирдлагын хуудас (бараа, импорт, тохиргоо) компьютерт зориулагдсан, утсанд уншигдахуйц ч засварлахад ≥ 1024 px зөвлөнө.

## 12. Аюулгүй байдал (клиент тал)

- CSP nonce-той (`proxy.ts`), `frame-ancestors 'none'`, зөвхөн Supabase, Sentry, OpenFreeMap домэйн.
- `service_role` түлхүүр web апп-д **байхгүй** (зөвхөн worker).
- `dangerouslySetInnerHTML` зөвхөн брэндийн CSS хувьсагчид (тооноос үүсгэсэн).
- Файл хуулах: төрөл, хэмжээг клиент ба Storage бодлогоор хоёуланд нь шалгана (лого 2 МБ, Excel 20 МБ).

## 13. Гүйцэтгэлийн төсөв

| Хэмжүүр | Зорилт |
|---|---|
| Удирдлагын хуудасны JS (gzip, эхний ачаалал) | ≤ 170 KB |
| POS | ≤ 250 KB, хоёр дахь ачааллаас офлайн |
| LCP (4G, дунд утас) | < 2.5 с |
| INP | < 200 мс |
| Газрын зураг, график, Excel | Зөвхөн хэрэгтэй хуудсанд dynamic import |
CI: `next build`-ийн гаралтаас маршрут бүрийн хэмжээг шалгаж, төсөв давбал анхааруулга.

## 14. Тест

| Түвшин | Хэрэгсэл | Юуг |
|---|---|---|
| Нэгж | Vitest | мөнгө, формат, галиг, палитр (контраст), zod схем, сагсны тооцоо |
| Компонент | Storybook 10 (`*.stories.tsx` компонентын хажууд) + Vitest (`test/stories.test.ts`: story бүр алдаагүй зурагдана) | `ui/`, `patterns/` бүр: light/dark × default/hover/focus/disabled/loading/error/empty. Одоо: Button, Input/Select/Money/FormField, Card/хоосон/ачаалж буй, POS баримт (онлайн, офлайн, буцаалт), Z-тайлан |
| Харагдах байдал | Playwright screenshot (story бүр, 2 сэдэв) | санамсаргүй өөрчлөлт |
| E2E | Playwright | байгууллага бүртгэх, бараа нэмэх, Excel импорт, POS борлуулалт (офлайн → онлайн), эрхгүй хуудас |
| Хүртээмж | axe (Playwright), гараар гараар туршилт | WCAG 2.1 AA |
