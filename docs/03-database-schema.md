# 03. Backend ба өгөгдлийн сангийн төлөвлөгөө

> Эх сурвалж: `sql/schema.sql` (v2). Энэ баримт тэр файлыг тайлбарлана; зөрвөл SQL файл зөв.
> v1 ноорог (`sql/schema_v1_draft.sql`)-аас юу, яагаад өөрчлөгдсөнийг `reviews/01-backend-review.md`-аас харна уу.
> Шалгасан байдал: Postgres 16 + Supabase орлуулга дээр бүрэн ачаалагдсан, 49 хүснэгт бүгд RLS-тэй, 17 утааны шалгалт амжилттай (`sql/tests/`).

## 1. Backend-ийн хэлбэр

```
Хөтөч / POS (Next.js)                     Гадны POS, Excel, API
   │  RSC + Server Actions                         │ Idempotency-Key, HMAC
   ▼                                               ▼
Supabase: PostgREST (RLS) ── RPC (security definer) ── Postgres 17
   │                │                                   │ pgmq дараалал
   │ Realtime (private channel)                         ▼
   │                                       Ажилчин (Node 26, Монгол VPS)
   ▼                                         ├─ И-баримт PosAPI 3.0 (127.0.0.1:7080)
Дашбоард                                     ├─ QPay шалгалт (payment/check)
                                             ├─ Импорт задлах, баталгаажуулах
                                             └─ Нэгтгэл, өглөөний тойм, мэдэгдэл
```

Тусдаа API сервер байхгүй. Бизнесийн логик хоёр газар л амьдарна:
1. **Postgres RPC** — олон хүснэгтэд хүрдэг, мөнгө, үлдэгдэлтэй холбоотой гүйлгээ (атомар, нэг транзакц).
2. **Ажилчин** — гадны системтэй ярилцдаг, удаан, давтан оролддог ажил (pgmq-ээс авна).

Next.js-ийн Server Action нь зөвхөн оролтыг zod-оор шалгаж, RPC эсвэл энгийн CRUD дуудна. Бизнесийн дүрэм Server Action дотор бичигдэхгүй (тэгвэл офлайн синк, API push хоёр өөр дүрэмтэй болно).

## 2. Үндсэн зарчим (бүх хүснэгтэд)

| Зарчим | Хэрэгжүүлэлт |
|---|---|
| Тенантын тусгаарлалт | Бүх хүснэгт `organization_id`-тэй. Эцэг хүснэгт `unique (organization_id, id)`, хүүхэд `foreign key (organization_id, x_id)` → өөр байгууллагын салбар, бараа руу заах боломжгүй (RLS алдаатай байсан ч DB өөрөө хамгаална). |
| Устгахгүй | `archived_at`. Санхүүгийн мөр (борлуулалт, хөдөлгөөн, аудит) засагдахгүй, устахгүй; буцаалт, хүчингүй болголтоор засна. RLS-д delete бодлого огт байхгүй. |
| Мөнгө, тоо | Мөнгө `numeric(14,2)`, өртөг `numeric(18,4)`, тоо хэмжээ `numeric(14,3)` (кг, литр). `float` хориотой. |
| Цаг | `timestamptz` (UTC). Тайлан `business_date`-аар (байгууллагын цагийн бүс, ээлж нээгдсэн өдөр). |
| ID | Ихэнх нь `gen_random_uuid()`. Клиент үүсгэдэг (борлуулалт, ээлж) нь UUIDv7 (`app.uuid_v7()`) — цагаар эрэмбэлэгдэж индекс жигд өснө. Том логийн хүснэгт `bigint identity`. |
| Хайлт | `products.search_text` = кирилл→латин галиг + жижиг үсэг (`app.search_norm`). «tsamts», «цамц», «Цамц» бүгд олдоно. GIN trigram индекс. |
| Аудит | Trigger (`app.audit_row`) өөрчлөгдсөн талбарын өмнө/дараах утгыг `audit_log`-д бичнэ. IP, user agent нь PostgREST-ийн header-ээс. `audit_log` зөвхөн нэмэгдэнэ (trigger + эрх хураалт). |
| Функц | `security definer` бүр `set search_path = ''`, нэрийг бүтэн бичнэ. |

## 3. Модулиуд ба хүснэгтүүд

Бүтэн багана, төрөл, хязгаарлалтыг `sql/schema.sql`-ээс харна. Энд гол баганыг л бичив.

### 3.1 Платформ
| Хүснэгт | Гол баганууд | Тайлбар |
|---|---|---|
| `plans` | code, name, limits jsonb | Багц (салбар, хэрэглэгчийн хязгаар) |
| `platform_admins` | user_id | Супер админ. Профайлын туг биш, тусдаа хүснэгт: хэрэглэгч өөрөө өөрийгөө админ болгож чадахгүй. |
| `organizations` | slug (URL; `admin`, `api`, `pos` гэх мэт маршрутын нэр хориотой), legal_name, display_name, industry, description, founded_year, registry_no (РД/ТТД), legal_form, is_vat_payer, is_city_tax_payer, timezone, currency, status, onboarding_step 1–5, plan_id, branding, contacts, address, settings (jsonb) | Бүртгэлийн 4 алхам `onboarding_step`-ээр үргэлжилнэ (тасарвал үргэлжлүүлнэ). jsonb-ийн бүтцийг zod схем тодорхойлно (§6). |
| `support_sessions` | admin_user_id, organization_id, reason ≥10 тэмдэгт, expires_at ≤ 8 цаг | Супер админ байгууллагын өгөгдлийг зөвхөн нээлттэй сешнээр харна. Байгууллагын хэрэглэгчид «Дэмжлэг нэвтэрсэн» баннер харагдана. |

### 3.2 Хэрэглэгч ба эрх
| Хүснэгт | Гол баганууд | Тайлбар |
|---|---|---|
| `profiles` | full_name, phone (+976XXXXXXXX), locale, theme (light/dark/system), density | Хэрэглэгчийн тохиргоо, байгууллагаас үл хамаарна. |
| `memberships` | organization_id, user_id, status, pin_hash, pin_failed_count, pin_locked_until | Нэг хүн олон байгууллагад. PIN нь `crypt()` bcrypt, 5 удаа буруу бол түгжинэ. PIN талбарууд клиентэд хэзээ ч уншигдахгүй. |
| `permissions` | code (`sales.refund`), module, description | Каталог кодоор удирдагдана (migration). |
| `roles` | organization_id (null = системийн загвар), code, name | Шинэ байгууллагад Худалдагч, Салбарын менежер, Админ, Удирдлага загвараас хуулагдана. |
| `role_permissions` | role_id, permission_code, limits jsonb | `{"max_discount_pct":10}` — хязгаараас дээш бол батламж. |
| `role_assignments` | membership_id, role_id, region_id \| branch_id \| (хоёул null = байгууллага), valid_from, valid_until | **Хэн + үүрэг + хаана + хэзээ хүртэл.** Түр эрх `valid_until`-ээр. |
| `invitations` | membership_id, token_hash, expires_at | Урилгын токены зөвхөн hash. |

### 3.3 Бүтэц
| Хүснэгт | Гол баганууд | Тайлбар |
|---|---|---|
| `regions` | name, code | Сонголттой. |
| `branches` | code (S03), name, kind, province, district, khoroo, address_line, lat/lng `numeric(9,6)` (Монголын хүрээнд шалгана), ebarimt_district_code, opening_hours, phone, manager_membership_id, status | Хаягийг jsonb биш баганаар: аймаг/дүүргээр шүүх, тайлан гаргахад. |
| `devices` | branch_id, code (K1), name, ebarimt_pos_no, receipt_seq, last_seen_at, app_version | Баримтын дугаар `S03-K1-000123`. |

### 3.4 Каталог
| Хүснэгт | Гол баганууд | Тайлбар |
|---|---|---|
| `units` | code (ш, кг), allows_fraction | |
| `categories` | parent_id, sort_order | Мод. Гүнзгий биш (≤4 түвшин) тул recursive CTE хангалттай; ltree шаардлагагүй. |
| `brands` | name | |
| `products` | name, kind (goods/service/bundle), category_id, brand_id, base_unit_id, vat_type, city_tax_applies, classification_code (И-баримт), track_stock, search_text | Барааны «карт». Үнэ, SKU, бар код энд **байхгүй**. |
| `product_variants` | product_id, sku, name, attributes jsonb, is_default | **Худалдаалагдах нэгж.** Өнгө/размергүй бараа ч нэг үндсэн хувилбартай. Борлуулалт, үлдэгдэл бүгд variant_id-аар. |
| `product_units` | product_id, unit_id, factor | 1 хайрцаг = 24 ш. |
| `barcodes` | variant_id, barcode, unit_id | Нэг хувилбар олон бар кодтой (ширхэг, хайрцаг). Байгууллага дотор давтагдашгүй. |
| `bundle_components` | bundle_variant_id, component_variant_id, qty | Багц зарагдахад бүрэлдэхүүн хасагдана. |
| `variant_prices` | variant_id, branch_id (null = байгууллагын үндсэн), price, valid tstzrange | **Үнийн нэг эх сурвалж ба түүх.** Ижил хувилбар+салбарт хугацаа давхцахгүй (exclusion constraint). Ирээдүйд эхлэх үнэ (урамшуулал) ч энд. |
| `branch_variant_settings` | branch_id, variant_id, is_sellable, min_qty, reorder_qty | Салбарт зарах эсэх, доод үлдэгдэл. |
| `current_prices` (view) | branch_id, variant_id, price, is_branch_override | Салбарын үнэ байвал түүнийг, үгүй бол үндсэн үнийг. |

### 3.5 Үлдэгдэл
| Хүснэгт | Гол баганууд | Тайлбар |
|---|---|---|
| `stock_movements` | branch_id, variant_id, movement_type, qty (тэмдэгтэй, үндсэн нэгжээр), unit_cost, business_date, source_type/source_id/source_line | **Өөрчлөгдөхгүй журнал.** PK `(business_date, id)` — сараар партишн хийхэд бэлэн. Давхар боловсруулалтаас unique хамгаална. |
| `stock_balances` | branch_id, variant_id, qty, avg_cost, is_negative_flag | Журналаас тооцсон одоогийн үлдэгдэл. RPC мөрийг түгжиж атомаар шинэчилнэ. Шөнө журналтай тулгах ажил зөрүүг мэдэгдэнэ. |
| `stocktakes`, `stocktake_lines` | status, scope; system_qty, counted_qty | Тооллого: эхлэх үеийн агшин зураг → тоолох → хянах → батлах (adjustment хөдөлгөөн). |

### 3.6 Борлуулалт
| Хүснэгт | Гол баганууд | Тайлбар |
|---|---|---|
| `shifts` | device_id, opened_by, business_date, opening/expected/counted_cash, cash_difference (тооцоолсон) | Төхөөрөмжид нэг л нээлттэй ээлж. |
| `sales` | id (клиент UUIDv7), branch_id, device_id, shift_id, cashier_id, kind (sale/return), original_sale_id, receipt_no, status, source, sold_at, business_date, subtotal, discount_total, vat_total, city_tax_total, total, ebarimt_status, customer_tin, import_batch_id, integration_source_id, external_id, void_* | Гадны баримт `(integration_source_id, external_id)`-аар нэг л удаа. Буцаалт тусдаа хүснэгт биш — `kind='return'` + эх баримт. Тайлан нэг хүснэгтээс. `check (total = subtotal - discount_total)`. Партишнгүй, BRIN-гүй (жилд ~55 сая мөр хүртэл B-tree хангалттай). |
| `sale_items` | sale_id, line_no, variant_id, unit_id, qty, base_qty, unit_price, discount_amount, line_total, vat_amount, city_tax_amount, vat_type, unit_cost | Зарагдах үеийн үнэ, татвар, өртгийн **агшин зураг**. PK `(business_date, id)`, партишнд бэлэн. |
| `sale_payments` | method, amount, tendered, reference | Холимог төлбөр. Нийлбэр = total гэдгийг RPC шалгана. |

### 3.7 Татвар, төлбөр
| Хүснэгт | Гол баганууд | Тайлбар |
|---|---|---|
| `ebarimt_receipts` | sale_id, receipt_type B2C/B2B, bill_id (ДДТД), lottery, qr_data, status, attempts, last_error, request/response | Борлуулалттай нэг транзакцид `pending` үүснэ + pgmq-д мессеж. Ажилчин илгээнэ, алдаа бол давтана. Нэг борлуулалтад нэг идэвхтэй баримт. |
| `payment_transactions` | provider, provider_invoice_id (unique), amount, status, last_checked_at, paid_at | QPay callback ирсэн ч `payment/check`-ээр баталгаажуулна. Ижил invoice хоёр удаа тооцогдохгүй. |

### 3.8 Интеграци ба импорт
| Хүснэгт | Тайлбар |
|---|---|
| `integration_sources` | Эх сурвалж бүр (файл, API push, webhook, pull холбогч), `field_ownership` — аль талбарыг хэн эзэмших. Нууц утга Supabase Vault-д. |
| `api_keys` | key_prefix (харуулах), key_hash, scopes[], branch_ids[], expires_at, revoked_at. Түлхүүр өөрөө зөвхөн үүсэх үед нэг удаа харагдана. |
| `import_batches` | entity, file_path, file_sha256 (ижил файлыг хоёр удаа батлахгүй), mapping (дахин ашиглана), status, тоонууд. |
| `import_rows` | row_no, raw (өөрчлөгдөхгүй), normalized, status (new/update/unchanged/error), errors[] (талбар, код, монгол мессеж), target_id. |
| `external_refs` | (source_id, entity_type, external_id) → internal_id, content_hash. |
| `sync_conflicts` | field, current_value, incoming_value, status, resolved_by. |
| `idempotency_keys` | API push-ийн давхардлаас хамгаална (24 цаг). |

### 3.9 Хяналт, тайлан
| Хүснэгт | Тайлбар |
|---|---|
| `audit_log` | Хэн, хэзээ, юуг, өмнө/дараа, IP, дэмжлэгийн сешн. Зөвхөн нэмэгдэнэ. Унших эрх `audit.view`. |
| `approvals` | Хөнгөлөлт, буцаалт, хүчингүй болголт, үнэ, үлдэгдэл засвар. 15 минутын хугацаа. Өөрийгөө батлахыг DB хориглоно. |
| `notifications` | Хэрэглэгч бүрийн мэдэгдэл. |
| `daily_branch_sales`, `daily_variant_sales`, `hourly_branch_sales` | Дашбоардын нэгтгэл. Борлуулалтын RPC өдрийн дүнг шууд нэмнэ (дашбоард 5 секундэд), нарийвчилсныг ажилчин pgmq-ээс тооцно. |
| `branch_targets` | Салбарын зорилт (хугацаа давхцахгүй). |
| `holidays` | Улсын (organization_id null) ба байгууллагын баяр — Цагаан сартай харьцуулахад. |

## 4. RLS ба эрхийн загвар

Туслах функцүүд (бүгд `stable security definer`, `search_path = ''`):

| Функц | Буцаах утга |
|---|---|
| `app.org_ids()` | Идэвхтэй гишүүнчлэлтэй байгууллагууд + нээлттэй дэмжлэгийн сешн |
| `app.branch_ids()` | Үүрэг оноолтын хүрээ (байгууллага → бүх салбар, бүс → бүсийн салбарууд, салбар → тэр салбар), хугацаа харгалзсан |
| `app.has_permission(org, perm, branch?)` | Тухайн хүрээнд эрх байгаа эсэх |
| `app.is_platform_admin()` | Супер админ эсэх |

### 4.1 Зөвшөөрлийн каталог ба загвар үүрэг (`schema.sql` §11б-д суулгасан)

| Модуль | Зөвшөөрөл | Худалдагч | Салбарын менежер | Админ | Удирдлага |
|---|---|:-:|:-:|:-:|:-:|
| Дашбоард, тайлан | dashboard.view, reports.view | | ✓ | ✓ | ✓ |
| | reports.finance.view (өртөг, ашиг) | | | | ✓ |
| Борлуулалт | sales.create, shift.manage | ✓ | ✓ | | |
| | sales.refund | ✓ (≤50,000₮) | ✓ | | |
| | sales.discount | ✓ (≤5%) | ✓ (≤20%) | | |
| | sales.void, approvals.decide | | ✓ | | ✓ (батлах) |
| Каталог | catalog.manage, price.update | | | ✓ | |
| Үлдэгдэл | stock.view | ✓ | ✓ | ✓ | ✓ |
| | stock.adjust, stock.count, stock.transfer.create | | ✓ | | |
| | stock.settings | | ✓ | ✓ | |
| | stock.transfer.approve | | | | ✓ |
| Интеграци | imports.manage, integrations.manage | | | ✓ | |
| Байгууллага | branches.manage, members.manage, roles.manage, settings.manage | | | ✓ | |
| | devices.manage | | ✓ | ✓ | |
| | audit.view | | | ✓ | ✓ |

Хязгаарын тоо (50,000₮, 5%, 20%) нь анхдагч утга; байгууллага өөрийн хуулбар үүргээ засна. Хязгаараас дээш үйлдэл → `approvals`.

Бодлогын дүрэм:
- **A. Унших:** байгууллагын хүснэгт `organization_id = any ((select app.org_ids())::uuid[])`; салбарын хүснэгт нэмж `branch_id = any (...branch_ids()...)`. `(select …)` боодол нь функцийг мөр бүрд биш, асуулгад нэг л удаа ажиллуулна.
- **B. Нэг хүснэгтийн CRUD** (бараа, ангилал, салбар, үнэ…): insert/update бодлого + `has_permission` + аудит trigger.
- **C. Олон хүснэгтийн гүйлгээ** (борлуулалт, импорт батлах, үлдэгдэл, тооллого, ээлж): бичих бодлого **огт байхгүй**, эрх нь хураагдсан. Зөвхөн RPC.
- **D. Устгах бодлого байхгүй.**
- **Нууц багана:** өртөг (`unit_cost`, `avg_cost`, `cogs`), `pin_hash`, `key_hash`-ийг баганын түвшинд хаасан. Supabase нь `authenticated`-д хүснэгтийн бүтэн SELECT өгдөг тул баганын REVOKE ажилладаггүй; иймд хүснэгтийн эрхийг хурааж, бусад баганад л буцааж өгсөн (шалгалтаар батлагдсан). Өртөг, ашгийг `reports.finance.view` эрхтэй тайлангийн RPC л буцаана.
- `anon` ямар ч хүснэгтэд хандахгүй. Нэвтрэх хуудасны лого Storage-ийн public bucket-аас.
- CI: `pg_tables`-д `rowsecurity = false` хүснэгт байвал алдаа (01-д бичсэн DoD).

Storage бодлого (`storage.objects`): `org-assets/{org_id}/…` (лого, барааны зураг) — тухайн байгууллагын гишүүн унших, `settings.manage`/`catalog.manage` бичих; `imports/{org_id}/…` — `imports.manage`; `public-branding/{org_slug}/…` — нийтэд унших (зөвхөн нэвтрэх хуудасны лого).

Realtime: зөвхөн private channel, `realtime.messages` дээр RLS. Сэдэв `org:{org_id}:branch:{branch_id}`; 1.7-р давталтад `record_sale`-д `realtime.send`-ээр жижиг дохио (дүн биш, «шинэчил» гэсэн) нэмнэ. Ингэснээр Realtime нь хүснэгтийн өөрчлөлтийг бүхэлд нь цацахгүй, RLS-ийг мөр бүрд шалгах ачаалал үүсэхгүй.

## 5. RPC жагсаалт

| RPC | Эрх | Юу хийнэ | Төлөв |
|---|---|---|---|
| `record_sale(jsonb)` | sales.create / sales.refund | Эрх шалгаад дотоод `app.post_sale`-ийг дуудна: борлуулалт/буцаалт, мөр, татвар (үнэд багтсан НӨАТ, НХАТ-ыг салгана), багцын бүрэлдэхүүн, үлдэгдэл (атомар, сөрөг бодлого), төлбөрийн нийлбэр, өдрийн нэгтгэл, И-баримтын дараалал (pgmq). Ижил ID дахин ирвэл давхардуулахгүй. | **Бичигдсэн, шалгагдсан** |
| `void_sale(sale_id, reason, approval_id)` | sales.void (+ батламж) | Хүчингүй болгож, үлдэгдлийг буцааж, И-баримт буцаах мессеж. | 2-р шат |
| `open_shift`, `close_shift` | shift.manage | Ээлж нээх/хаах, бэлэн мөнгөний тулгалт. | 2-р шат |
| `create_organization(jsonb)` | супер админ эсвэл өөрөө бүртгүүлэх | Байгууллага + анхны гишүүн + загвар үүргүүд + үндсэн нэгжүүд. | 1.2 |
| `invite_member`, `accept_invitation` | members.manage | | 1.3 |
| `verify_pin(membership, pin)` | — | PIN шалгаж, 5 алдаа бол түгжинэ. | 1.3 |
| `request_approval`, `decide_approval` | approvals.decide | | 1.3 / 2 |
| `upsert_product(jsonb)` | catalog.manage | Бараа + хувилбар + бар код + үнийг нэг дор (гар оруулгын маягт нэг дарцаар). | 1.4 |
| `import_commit(batch_id)`, `import_rollback(batch_id)` | imports.manage | Баталгаажсан мөрүүдийг нэг транзакцаар; буцаахад тухайн багцын бүх өөрчлөлтийг эсрэг хөдөлгөөнөөр. | 1.5 |
| `adjust_stock`, `transfer_stock`, `post_stocktake` | stock.adjust / stock.transfer.* | | 1.6 |
| `report_sales(org, from, to, group_by, branch_ids)` | reports.view (+ finance) | Нэгтгэлийн хүснэгтээс; өртөг, ашгийг зөвхөн finance эрхтэйд. | 1.7 |
| `ingest_sale(source_id, jsonb)` | зөвхөн service_role | Гадны POS-ын баримт (1А). Next.js `/api/v1` API түлхүүрийг шалгаад дуудна. `record_sale`-тэй ижил дотоод `app.post_sale`; `(integration_source_id, external_id)`-аар давхардахгүй. | **Бичигдсэн, шалгагдсан** |
| `get_session_context(slug)` | гишүүн | Байгууллага, брэнд, гишүүнчлэл, эрхийн жагсаалт, хамрах салбаруудыг **нэг** дуудлагаар (`[org]/layout.tsx`). | 1.1 |

## 6. jsonb талбаруудын бүтэц (zod-оор шалгана)

```ts
branding: { primary: "#RRGGBB", secondary?: "#RRGGBB",
            logo_light?: path, logo_dark?: path, icon?: path, receipt_footer?: string<=120 }
contacts: { email?, phone?: "+976…", website?, socials?: {kind,url}[], contact_person?: {name, phone, email} }
address:  { province, district, khoroo?, line, lat?, lng? }
settings: { negative_stock: "block" | "allow_flag", discount_approval_pct: number,
            ebarimt_enabled: boolean, city_tax_rate?: number /* 0-р шатанд баталгаажуулна */ }
```
DB нь jsonb-ийн бүтцийг шалгахгүй (уян хатан байлгах), харин RPC болон Server Action бүр zod-оор шалгана. `settings`-ийн утгыг RPC унших тул түлхүүр нэрийг өөрчлөх нь migration шаардана.

## 7. Дараалал (pgmq) ба ажилчин

| Дараалал | Хэн бичнэ | Ажилчин юу хийнэ | Давтах |
|---|---|---|---|
| `ebarimt` | record_sale, void_sale | PosAPI руу илгээх, `ebarimt_receipts` шинэчлэх | Экспоненциал, 24 цаг; дараа нь алдаатай гэж дашбоардад |
| `aggregates` | record_sale, import_commit | daily_variant, hourly нэгтгэл | Идемпотент дахин тооцоо |
| `imports` | Файл хуулсны дараа | Задлах, хэвшүүлэх, тааруулах, алдаа | — |
| `qpay_check` | Нэхэмжлэл үүсэхэд | 5 сек тутам 3 мин хүртэл `payment/check` | — |
| `notifications` | Олон | Өглөөний тойм, сэрэмжлүүлэг | — |

pgmq нь Postgres дотор тул мессеж борлуулалттай **нэг транзакцид** бичигдэнэ (тусдаа outbox хүснэгт хэрэггүй). Ажилчин `pgmq.read` → боловсруулах → `pgmq.archive`. pg_cron: шөнийн үлдэгдэл тулгалт, нэгтгэлийн бүрэн дахин тооцоо (өчигдрийн), хуучин `idempotency_keys` цэвэрлэх.

## 8. Гүйцэтгэл ба өсөлт

- Тооцоо: 50 байгууллага × ~3000 баримт/өдөр ≈ 150 мянга баримт, ~600 мянга мөр/өдөр; оргил ~4 гүйлгээ/сек. Supabase-ийн жижиг compute хангалттай.
- `sale_items`, `stock_movements` жилд ~200 сая мөр хүрвэл (≈ 1.5–2 жил) `business_date`-аар сарын партишн. PK, unique аль хэдийн `business_date`-тэй тул migration нь хүснэгт хуулахаас өөр өөрчлөлтгүй.
- Дашбоард зөвхөн нэгтгэлийн хүснэгт уншина (p95 < 2 сек). Түүхий `sales`-ээс тайлан гаргахгүй.
- Индекс бүр бодит асуулгатай холбоотой; шинэ индекс `explain (analyze, buffers)`-ийн үр дүнгүйгээр нэмэгдэхгүй.
- `record_sale` нэг баримтад ~10–20 мөр бичнэ; үлдэгдлийн мөрийн түгжээ нь зөвхөн ижил бараа, ижил салбарт л өрсөлдөнө.

## 9. Migration, нөөц

- Supabase CLI migration (`supabase/migrations/*.sql`), expand → migrate → contract.
- `schema.sql` бол анхны migration-ий эх. 1.1-р давталтад модуль бүрээр 10–12 migration болгон хуваана.
- PITR (Pro), сар бүр сэргээх дасгал (RTO 4 цаг, RPO 5 мин).
- Хувийн мэдээллийн хууль: хэрэглэгч устгах хүсэлтэд `profiles`-ийг нэргүйжүүлж, санхүүгийн бүртгэлийг хууль ёсны хугацаанд хадгална (хуулийн зөвлөгөөгөөр баталгаажуулна).

## 10. Тест

- `sql/tests/smoke_test.sql` — одоо 17 шалгалт. 1.1-р давталтад pgTAP болгоно.
- pgTAP-д заавал: RLS (хэрэглэгчийн 4 төрөл × хүснэгт бүр), тенант FK, RPC-ийн алдааны зам бүр, аудит.
- k6: `record_sale` 20 зэрэг касс, нэг бараа — үлдэгдэл зөрөхгүй байх.

## 11. Ирээдүйн хүснэгтүүд (MVP-д үгүй)

`customers`, `loyalty_accounts`, `suppliers`, `purchase_orders` + `purchase_order_lines` (орлого), `stock_transfers` + lines (одоо `stock_movements`-ийн transfer_out/in хосоор), `promotions` + rules, `price_lists` (бөөний үнэ), `cash_movements` (ээлжийн бэлэн мөнгөний орлого/зарлага), `fifo_layers` (FIFO өртөг шаардвал).
