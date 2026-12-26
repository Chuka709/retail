# 02. Технологийн стек

Хувилбар: 1.0 · Хувилбаруудыг npm registry, албан эх сурвалжаас **2026-12-14**-нд шалгасан.

## Сонголтын дүрэм

1. **Тогтвортой мөр:** npm-ийн `latest` (beta, rc, canary биш). Шинэ гол хувилбар (major) гарснаас хойш 2 сараас бага болсон, эсвэл нэг ч дэд хувилбар (minor) гараагүй бол өмнөх major-ийн сүүлийн хувилбарыг авна.
2. **Хөнгөн:** нэг ажилд нэг сан. ORM, UI kit, state менежментийн том сан, тусдаа backend framework хэрэглэхгүй.
3. **Хадгалагддаг:** сүүлийн 6 сард шинэчлэгдсэн, идэвхтэй засвартай сан. 2024 оноос хойш шинэчлэгдээгүй санг (жишээ нь exceljs) авахгүй.
4. **Түгжих:** `pnpm-lock.yaml` заавал; Renovate долоо хоног бүр PR нээнэ, major шинэчлэлийг гараар хянана.

## Үндсэн стек

| Давхарга | Сан / хэрэгсэл | Хувилбар | Яагаад | Татгалзсан хувилбар |
| --- | --- | --- | --- | --- |
| Ажиллах орчин | Node.js LTS | 26.x (26.15.0) | 2026-10 сараас Active LTS; Vercel-д 2026-10-29-нөөс шинэ төслийн анхдагч | Node 24 (maintenance LTS руу орсон) |
| Багц менежер | pnpm | 12.x (12.29.0) | Хурдан, workspace, хатуу хамаарал | npm, yarn |
| Фреймворк | Next.js (App Router) | 16.5.x | RSC, Server Actions, Turbopack; 16.3-аас TypeScript 7-оор төрөл шалгадаг | Remix, Vite SPA |
| UI сан | React, React DOM | 19.3.x | Next 16-ийн peer | – |
| React Compiler | babel-plugin-react-compiler | 1.0.0 | Гараар memo хийх шаардлагагүй (`reactCompiler: true`) | – |
| Хэл | TypeScript | 7.0.x | Go дээр бичигдсэн, 10 дахин хурдан шалгалт; Next 16.3+ дэмждэг | TS 6.0.3 (гүүр хувилбар) |
| Стиль | Tailwind CSS | 4.3.x | CSS хувьсагчид суурилсан токен, тохиргоо бага | CSS-in-JS (runtime зардал) |
| Компонент | shadcn/ui (CLI) + radix-ui | CLI 4.x, radix-ui 1.8.x | Кодыг төсөлд хуулдаг тул бүрэн өөрийн токеноор солих боломжтой; хүртээмж Radix-д шийдэгдсэн | MUI, Ant Design (хүнд, «загварлаг» харагдана) |
| Дүрс | lucide-react | 1.x | Нэг зураасны зузаан, tree-shake | Олон сан холих |
| Өнгө | culori | 4.0.x | OKLCH палитр, WCAG контрастын тооцоо, жижиг | chroma-js |
| Мэдэгдэл (toast) | sonner | 2.0.x | Жижиг, Radix-тай нийцтэй | react-toastify |
| Командын самбар | cmdk | 1.1.x | Ctrl+K, shadcn-ий Command-ын суурь | kbar |
| Маягт | react-hook-form + @hookform/resolvers | 7.93.x + 7.0.x | Удирдлагагүй (uncontrolled) тул хурдан, олон алхамтай хөтөчид тохиромжтой | Formik |
| Шалгалт (schema) | zod | 4.6.x | Клиент, сервер, jsonb тохиргоог нэг схемээр шалгана | yup |
| URL төлөв | nuqs | 2.10.x | Хугацаа, салбарын шүүлтүүрийг URL-д хадгалж хуваалцах | Өөрөө бичих |
| Клиент кэш | @tanstack/react-query | 5.108.x | Зөвхөн POS, засварлах хүснэгт зэрэг клиент арлуудад | SWR |
| Хүснэгт | @tanstack/react-table | 9.3.x | Headless, баганын нуух/эрэмбэ/сонголт | AG Grid (хүнд, лиценз) |
| Жагсаалтын виртуалчлал | @tanstack/react-virtual | 3.14.x | 10,000+ мөр | react-window |
| Клиент төлөв | zustand | 5.1.x | Зөвхөн POS-ын сагс, ээлжийн төлөв | Redux Toolkit |
| Олон хэл | next-intl | 4.17.x | App Router, RSC дэмжлэг, монгол үндсэн | i18next |
| Огноо | date-fns + @date-fns/tz | 4.4.x + 1.5.x | Asia/Ulaanbaatar бизнесийн өдөр, tree-shake | moment, dayjs |
| График | recharts | 3.11.x | React-д ойр, хангалттай хөнгөн, токеноор өнгө | ECharts (~1 МБ), visx (их код) |
| Газрын зураг | maplibre-gl | 6.22.x | Төлбөргүй, вектор. 1.3-т зөвхөн салбарын маягтад нэг цэг сонгоход шууд API (useEffect) хангалттай тул `@vis.gl/react-maplibre` wrapper-ийг одоохондоо нэмээгүй; дашбоардын олон цэгтэй газрын зурагт (1.6) хэрэг болбол нэмнэ | Mapbox (төлбөртэй), Leaflet (растер) |
| Газрын зургийн tile | OpenFreeMap (эхлээд) → Монголын PMTiles (нөөц) | pmtiles 4.5.x | OpenFreeMap: түлхүүргүй, хязгааргүй, арилжаанд үнэгүй, гэхдээ SLA-гүй; иймд Монголын хэсгийг PMTiles болгож Storage-д нөөц байлгана | OSM-ийн tile сервер (их ачааллыг хориглодог) |
| CSV | papaparse | 5.7.x | Хөтөч дээр уншина (1.5: 20 МБ хүртэл, үндсэн thread; хэрэгтэй үед нь динамик import). Том файлд Worker руу шилжүүлж болно | – |
| Excel унших/бичих | read-excel-file / write-excel-file | 9.3.x / 4.1.x | Жижиг, идэвхтэй. 1.5-д `read-excel-file/universal-single-thread` (Next bundle-д worker файл алдагдах эрсдэлгүй); загвар .xlsx нь `public/templates/`-д бэлэн файл | SheetJS npm 0.18.5 (2022 оноос шинэчлэгдээгүй, мэдэгдэж буй CVE), exceljs (2024-12-оос хойш шинэчлэгдээгүй) |
| Офлайн өгөгдөл | dexie | 4.4.x | IndexedDB, query, transaction. 2-р шатны эхэнд (офлайн касс) сан нэмээгүй: хоёрхон store (каталог, дараалал) тул `features/pos/lib/offline-db.ts` дахь 50 мөрийн боодол хангалттай; хайлт, индекс хэрэг болбол dexie нэмнэ | localForage |
| Service Worker | serwist (@serwist/turbopack) | 9.6.x | Turbopack-тай ажилладаг PWA. Офлайн кассын эхний хувилбарт гараар бичсэн `public/sw.js` (зөвхөн POS хуудас, `/_next/static`); precache manifest, шинэчлэлтийн урсгал хэрэг болбол serwist руу шилжинэ | next-pwa (хаягдсан) |

## Өгөгдөл ба сервер

| Давхарга | Сонголт | Хувилбар | Тайлбар |
| --- | --- | --- | --- |
| Өгөгдлийн сан | Supabase Postgres | 17.x | Supabase-ийн одоогийн мөр (2026-09-д 17.11 гарсан); PG 18 нь Supabase-д албан ёсоор зарлагдаагүй |
| Өргөтгөл | pg_trgm, unaccent, pgmq, pg_cron, pgTAP | Supabase-д багтсан | Хайлт, дараалал, хуваарьт ажил, RLS тест. PostGIS авахгүй: координат `numeric` + haversine функц хангалттай |
| JS клиент | @supabase/supabase-js + @supabase/ssr | 2.120.x + 0.12.x | Cookie-д суурилсан сешн RSC, Server Action, `proxy.ts`-д (Next 16-д middleware-ийн шинэ нэр) |
| CLI | supabase | 3.x | Локал стек, migration, `gen types`, `test db`. Хөгжүүлэлтийн хэрэгсэл тул major-ийн насны дүрмээс чөлөөлөв |
| ORM | **Хэрэглэхгүй** | – | Бичилт бүгд Postgres RPC функц, унших нь supabase-js + үүсгэсэн төрөл. ORM нь RLS-ийг тойрч service холболтоор бичих уруу татдаг |
| Worker | Node.js 26 + `postgres` драйвер + pgmq | postgres 4.3.x | Нэг жижиг сервис: pgmq-ээс уншина — импорт, нэгтгэл, И-баримт, webhook, QPay шалгалт |
| HTTP чиглүүлэгч | hono | 4.13.x | (1) Next.js-ийн `/api/v1` гадны POS-ын API (route handler дотор, нэг deploy, ижил zod схем), (2) worker-ийн эрүүл мэндийн шалгалт. Supabase Edge Function ашиглахгүй (Deno, өөр орчин). Hono 5 (2026-12-08) хэт шинэ тул 4-ийг авав |
| Лог | pino | 10.x | JSON лог |
| И-баримт | PosAPI 3.0 (локал үйлчилгээ) | ТЕГ-ийн | Worker-тэй нэг Монгол VPS дээр, Docker Compose-оор |

## Чанар, тест, хяналт

| Ажил | Хэрэгсэл | Хувилбар | Тайлбар |
| --- | --- | --- | --- |
| Lint + формат | Biome | 2.6.x | ESLint + Prettier-ийг нэг хурдан хэрэгслээр. React hooks дүрэм Biome-д бий |
| Unit тест | Vitest | 5.1.x | 5.0 нь 2026-09-д гарч, 5.1 хүртэл тогтворжсон |
| E2E, дэлгэцийн зургийн тест | Playwright | 1.66.x | `@next/playwright`-ийн `instant()` туслахтай |
| RLS тест | pgTAP (`supabase test db`) | – | Тенант тусгаарлалт |
| Ачааллын тест | k6 | Сүүлийн тогтвортой | POS, импорт, дашбоард |
| Компонентын каталог | Storybook + @storybook/nextjs-vite | 10.6.x | 11.0 нь 2026-12-01-нд гарсан тул 10-ыг авав. 2026-12-26-нд нэмсэн: `storybook`, `@storybook/nextjs-vite`, `@storybook/react` (Vitest-д `composeStories`), `vite` 8.4.2 (vitest-тэй ижил). esbuild-ийн build script хэрэггүй (`allowBuilds`) |
| Алдааны хяналт | @sentry/nextjs | 11.x | Вэб, worker хоёулаа |
| CI | GitHub Actions | – | PR бүрт бүх шалгалт, Supabase-ийн локал стекээр |

## Байршуулалт

| Хэсэг | Хаана | Тайлбар |
| --- | --- | --- |
| Next.js апп | Vercel | Функцийн бүсийг Supabase-ийн бүстэй ижил болгоно |
| Supabase | Pro төлөвлөгөө + PITR | Бүсийг 0-р шатны хүлээлтийн хэмжилтээр сонгоно |
| Worker + И-баримт гүүр | Монгол дахь VPS (Docker Compose) | PosAPI локал байх ёстой; нэг сервер, хоёр контейнер |
| Газрын зургийн нөөц tile | Supabase Storage (public) | Монголын PMTiles файл |

## Хувилбарын хүснэгт (package.json-д хуулах)

```json
{
  "engines": { "node": ">=26 <27" },
  "packageManager": "pnpm@12.29.0",
  "dependencies": {
    "next": "16.5.1",
    "react": "19.3.1",
    "react-dom": "19.3.1",
    "@supabase/supabase-js": "2.120.0",
    "@supabase/ssr": "0.12.7",
    "zod": "4.6.7",
    "radix-ui": "1.8.4",
    "lucide-react": "1.91.0",
    "culori": "4.0.2",
    "sonner": "2.0.8",
    "cmdk": "1.1.1",
    "react-hook-form": "7.93.0",
    "@hookform/resolvers": "7.0.16",
    "nuqs": "2.10.3",
    "@tanstack/react-query": "5.108.7",
    "@tanstack/react-table": "9.3.1",
    "@tanstack/react-virtual": "3.14.34",
    "zustand": "5.1.0",
    "next-intl": "4.17.2",
    "date-fns": "4.4.0",
    "@date-fns/tz": "1.5.0",
    "recharts": "3.11.3",
    "maplibre-gl": "6.22.0",
    "@vis.gl/react-maplibre": "8.1.3", // 1.3-т нэмээгүй, дашбоардын газрын зурагт
    "pmtiles": "4.5.0",
    "papaparse": "5.7.1",
    "read-excel-file": "9.3.27",
    "write-excel-file": "4.1.13",
    "dexie": "4.4.7", // 2-р шатны эхэнд нэмээгүй (offline-db.ts)
    "@serwist/turbopack": "9.6.0", // эхэнд нэмээгүй (public/sw.js)
    "@sentry/nextjs": "11.27.0"
  },
  "devDependencies": {
    "typescript": "7.0.2",
    "tailwindcss": "4.3.5",
    "babel-plugin-react-compiler": "1.0.0",
    "@biomejs/biome": "2.6.11",
    "vitest": "5.1.2",
    "@playwright/test": "1.66.0",
    "storybook": "10.6.10",
    "@storybook/nextjs-vite": "10.6.10",
    "@storybook/react": "10.6.10",
    "vite": "8.4.2",
    "supabase": "3.6.0"
  }
}
```

Хувилбарыг төсөл эхлэх өдөр `pnpm outdated`-ээр дахин шалгана. Patch хувилбар өөр байвал шинийг авна.

## Татгалзсан том шийдвэрүүд

| Санал | Яагаад татгалзсан |
| --- | --- |
| Тусдаа NestJS/Go backend | Ачаалал оргил үед ~4 баримт/сек. Postgres RPC + Server Action хангалттай; нэмэлт сервис = нэмэлт байршуулалт, хяналт |
| Prisma / Drizzle | RLS-ийн давуу талыг сулруулж, migration хоёр газар хөтлөгдөнө |
| tRPC | Server Actions ба RPC функц ижил ажлыг хийнэ |
| Kafka, Redis | pgmq, pg_cron одоогийн ачаалалд хангалттай; Redis хэрэгтэй болбол 4-р шатанд |
| Микро-фронтэнд | Нэг багийн нэг апп |
