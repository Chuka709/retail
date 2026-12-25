import { defineConfig } from '@playwright/test';

/**
 * E2E (01 §1.9): бодит Next апп (`next start`) + локал Supabase (бүтэн стек: auth, rest).
 * Хөтөчгүй: HTTP хүсэлт + хэрэглэгчийн сешнтэй RPC — касс, API-ийн урсгалыг төгсгөлөөс төгсгөл хүртэл.
 * Ажиллуулах: `pnpm db:start` (эсвэл `supabase start`) → `pnpm build` → `pnpm e2e` (apps/web).
 * Шаардлагатай env: NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, SUPABASE_SECRET_KEY (локал).
 */
const PORT = Number(process.env.E2E_PORT ?? 3100);

export default defineConfig({
  testDir: './e2e',
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: process.env.CI ? [['github'], ['list']] : 'list',
  use: { baseURL: `http://localhost:${PORT}` },
  webServer: {
    command: `pnpm start -p ${PORT}`,
    url: `http://localhost:${PORT}/login`,
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
  },
});
