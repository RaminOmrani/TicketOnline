# CLAUDE.md — project guide for AI assistants and developers

> Read this first. It is the single source of truth about how this project is built, what the
> owner has decided, and how to continue safely. Keep it updated when you change architecture,
> conventions or decisions. A Persian summary for the owner lives in `docs/HANDOFF-FA.md`.

## 1. What this is

**Millionaire Support** (مرکز پشتیبانی میلیونر) — a Persian, RTL, multi-company online ticketing
system for the software group «میلیونر» (Millionaire, softmiliac.com). Live at
**https://support.softmiliac.com**. Customers of four brands (میلیونر، CRM میلیونر، منوکلاب، شاپ مجهز)
open tickets to departments (فنی، مالی، فروش، …), attach files/images/video, record voice messages,
read a knowledge base, optionally chat with an AI assistant, and get answers from agents. Admins
manage companies, departments, agents, articles, SLA, SMS and settings.

Owner: Ramin Omrani (GitHub `RaminOmrani`). UI language is Persian; all user-facing text must be
Persian and RTL-correct. Brand: dark red / maroon `#8B0000`, "M" monogram logo.

## 2. Repository layout

```
TicketOnline/
├── CLAUDE.md                  ← this file
├── README.md                  ← Persian user/ops documentation (features, deploy, env, SMS templates)
├── docs/HANDOFF-FA.md         ← Persian handoff: history of decisions + what is pending
├── docs/screenshots/          ← README screenshots
├── server/                    Node 22 (ESM) + Express + better-sqlite3 + Socket.IO
│   └── src/
│       ├── index.js           app bootstrap, helmet/CSP (dynamic frame-src for AI embed), routes, static client
│       ├── config.js          env → config (ports, JWT, SMTP, SMS env fallbacks, data dir)
│       ├── db.js              SQLite schema + idempotent migrations (ensureColumn) — never edit old DDL, add migrations
│       ├── seed.js            first-run seed (companies, departments, admin, canned, KB) + one-off data fixes
│       ├── socket.js          Socket.IO auth + rooms (user:{id}, staff, dept:{id}, ticket:{id})
│       ├── jobs.js            cron-ish jobs: auto-close resolved, SLA overdue warnings, purge read notifications (5 min), temp cleanup
│       ├── lib/
│       │   ├── auth.js        JWT cookie `ms_token`, CSRF (X-Requested-With), roles, sanitizeUser, normalizeMobile
│       │   ├── tickets.js     core domain: createTicket, addMessage, changeStatus, assignTicket, shapeTicket/Message/Event (customer anonymisation), SLA due computation
│       │   ├── businessHours.js  working-hours SLA math (Tehran UTC+3:30, day keys sat..fri)
│       │   ├── settings.js    DEFAULT_SETTINGS, get/setSetting (cached), publicSettings(), nextTicketNumber(companyId)
│       │   ├── notify.js      in-app notifications, e-mail (nodemailer), SMS (Melli Payamak patterns / Kavenegar), smsConfig() = panel settings over env
│       │   ├── upload.js      multer temp → data/uploads/YYYY/MM, sharp thumbnails
│       │   ├── realtime.js    emitToUser/Staff/Department/Ticket helpers
│       │   └── validate.js    zod helpers (validate, str, optStr, idParam, asyncHandler)
│       └── routes/            auth, tickets, files, canned, notifications, admin, companies, kb, ai, public
├── client/                    React 18 + Vite 6 + TypeScript + Tailwind 3 (RTL, Vazirmatn font)
│   └── src/
│       ├── App.tsx            routes (lazy pages), RequireAuth/RequireRole
│       ├── store/             auth.tsx (me/login/logout), config.tsx (public config + theme), realtime.tsx (socket → react-query invalidation, toasts)
│       ├── lib/               api.ts (fetch wrapper + XHR upload), format.ts (fa digits, Jalali dates, timeAgo, markdown, brand colour), types.ts, socket.ts
│       ├── components/
│       │   ├── layout/AppShell.tsx   sidebar, topbar, notification bell
│       │   ├── tickets/TicketTable.tsx (sortable portal-style table + mini list), TicketSidebar.tsx, badges.tsx (status/priority/dept icons)
│       │   ├── thread/        Composer, MessageBubble, Timeline (EventLine), attachments, VoiceRecorder, AudioPlayer
│       │   ├── RichEditor.tsx contentEditable Word-like editor for KB (HTML, sanitised server-side)
│       │   ├── AiChatStep.tsx AI assistant step (API proxy chat UI or iframe embed)
│       │   ├── BusinessHoursEditor.tsx, Logo.tsx (LogoMark, Logo, CompanyBadge), ui.tsx (Modal, Dropdown, Tabs, Field, Toggle…)
│       └── pages/             DashboardPage, TicketsPage, TicketPage, NewTicketPage (wizard), kb/*, admin/*, auth/*, CannedPage, CustomersPage, ProfilePage
├── deploy/                    install.sh (one-shot Ubuntu installer), nginx/, systemd/, backup.sh
├── Dockerfile, docker-compose.yml   multi-stage build; runs as uid 1000 → host ./data must be chown 1000:1000
├── scripts/                   smoke-api.mjs (API regression), smoke-ai.mjs + mock-ai.mjs (AI proxy test), screenshots.mjs (Playwright visual check)
└── .env.example
```

## 3. Running locally

```bash
npm install --prefix server && npm install --prefix client
cd server && NODE_ENV=development PORT=4000 node src/index.js      # API + serves client/dist if built
cd client && npm run dev                                           # Vite on :5173 with proxy to :4000
cd client && npx tsc --noEmit -p tsconfig.json && npm run build    # type-check + production build (must pass before commit)
```

Dev DB lives in `server/data/support.db` (git-ignored). First run seeds admin `admin@softmiliac.com / Admin@12345`
(override with `ADMIN_EMAIL`/`ADMIN_PASSWORD`) and a customer can be created via OTP login (in dev the
OTP code is returned as `dev_code` in the response and logged).

Tests: there is no unit-test suite. All scripts take `[baseUrl] [adminEmail] [adminPassword]` as optional args:

```bash
node scripts/smoke-api.mjs            # ~60 API checks: auth/OTP, settings, KB sanitising + scoping, ticket rules, sorting, notifications
node scripts/mock-ai.mjs &            # fake assistant backend on :4999 (POST /chat → {reply})
node scripts/smoke-ai.mjs             # AI proxy: enable/disable, api + embed modes, turn limit, CSP frame-src; restores settings
node scripts/screenshots.mjs          # Playwright → ./scratch-shots/*.png (light+dark, admin+customer); server must have been
                                      # started AFTER `npm run build` in client/ (dist presence is checked at startup)
```

`screenshots.mjs` imports Playwright from `$PLAYWRIGHT` or `/opt/node22/lib/node_modules/playwright/index.mjs`
(global install in the cloud sandbox), falling back to a local `playwright` package. Always run `node --check`
on edited server files and `tsc --noEmit` + `npm run build` for the client.

Gotcha: `pkill -f "node src/index.js"` kills your own shell (pattern matches it). Use
`pkill -f "^node src/index.js"`.

## 4. Deployment (production)

- VPS: Ubuntu, IP 82.115.8.170, path `/var/www/millionaire-support`, Docker Compose, nginx + certbot
  in front (nginx also serves another app, "Telkap", on the same box). The owner operates it via VNC
  terminal as root. Update command the owner knows:
  `cd /var/www/millionaire-support && git pull && docker compose up -d --build`
- Branch deployed: `claude/ticketing-system-softmiliac-2k9y92` (see §9). `deploy/install.sh` clones that branch.
- Data: `./data` on host (SQLite WAL + uploads + branding). Container runs as `node` (uid 1000).
- Env: see `.env.example`. JWT_SECRET required in prod. SMTP optional. SMS can be configured in the
  admin panel instead of env (panel values override env).
- Health: `GET /api/public/health`.

## 5. Domain model (SQLite)

Tables: `users` (role customer|agent|admin, email/mobile unique, notify flags), `companies`
(name, slug, logo, color, ticket_prefix, ticket_counter, business_hours JSON), `products`
(per company), `departments` (company_id, icon, SLA minutes, auto_assign, business_hours override),
`agent_departments`, `tickets` (number `PREFIX-1001`, company_id, department_id, customer_id,
assignee_id, status, priority, due_at, first_response_due_at, agent_first_viewed_at, unread counters,
rating), `messages` (type message|note|system; notes are staff-only), `attachments`, `ticket_events`
(audit trail per ticket), `canned_responses`, `notifications` (is_read, read_at), `settings`
(key/value JSON), `kb_articles` (body_format markdown|html, company_id, department_id, is_faq,
cover_image), `otp_codes`, `password_resets`, `audit_log`.

Statuses: open → in_progress → waiting_customer → resolved → closed. Priorities: low, normal, high, urgent.

Migrations: `db.js` runs `CREATE TABLE IF NOT EXISTS` plus `ensureColumn(table, col, ddl)`. Add new
columns there; never alter existing DDL strings. One-off data fixes go in `seed.js` and must be idempotent.

## 6. API surface (all under `/api`, JSON, cookie auth, CSRF header `X-Requested-With: XMLHttpRequest`)

- `public`: GET /config (settings, companies+departments+products, channels), GET /health
- `auth`: POST /register, /login, /logout, GET /me, PATCH /me, POST /me/password, /forgot, /reset, POST /otp/request, /otp/verify
- `tickets`: GET / (filters: view, status, priority, department_id, company_id, assignee_id, customer_id, q, sort, order, page), GET /summary,
  POST / (multipart: subject, department_id, priority, product, body, attachments[], voice, customer_id, ai_transcript), GET /:id,
  POST /:id/read, POST /:id/messages (multipart), PATCH/DELETE /:id/messages/:mid, PATCH /:id (status/priority/assignee/department/tags/due…),
  POST /:id/rate, POST /:id/typing, GET /:id/agents, DELETE /:id (admin)
- `files`: GET /:id, GET /:id/thumb (access-checked)
- `kb`: GET / (q, category, company_id, department_id, faq, sort, limit), GET /:slug, POST, PATCH /:id, DELETE /:id, POST /upload (images → /branding/kb/)
- `companies`: GET / (staff), POST, PATCH /:id, DELETE /:id, POST/DELETE /:id/logo (admin)
- `admin`: customers, staff, stats, departments CRUD, users CRUD, settings GET/PUT, settings/logo, settings/sms-test, audit, export/tickets.csv
- `notifications`: GET / (unread + read within 5 min), POST /read-all, POST /:id/read, DELETE /:id
- `ai`: POST /chat (proxy to assistant API), POST /test (admin)
- `canned`: CRUD

Socket.IO events: `message:new`, `message:updated`, `ticket:created`, `ticket:updated`, `ticket:event`,
`ticket:read`, `ticket:deleted`, `notification:new`, `typing`, `presence`.

## 7. Product rules the owner decided (do not regress)

Customer-facing:
- Customers never see agent identity (alias «کارشناس پشتیبانی»), assignee, SLA deadlines or internal notes.
- Customer sees «کارشناس در حال بررسی است» only after a staff member first opens the ticket (`agent_first_viewed_at`).
- Customers may **close** a ticket but can **never reopen or write into a closed ticket** (they open a new one).
  A *resolved* ticket reopens automatically when the customer sends a message.
- Ticket page: title only in the header (top-right); number/status/priority/company/department/dates in the
  left details panel; **composer sticky at the bottom**, thread chronological (oldest top), auto-scroll to newest;
  status events shown inline with faint separator lines.
- Ticket list: portal-style table (like hub.iranserver.com): number, title, company/product, department,
  created, last update, status (+customer/assignee for staff). Whole row clickable, column headers sort.
- New-ticket wizard order: company → department → guide/FAQ scoped to that department → (AI assistant, if enabled) → form
  with sticky action bar. The guide step lists the department's FAQ and, when the assistant is connected in `api` mode,
  its search box also asks the assistant's knowledge files («پاسخ از راهنماها»). That question/answer carries over into the
  chat step and then the ticket (draft subject/body for the customer, full transcript as a staff-only note). The guide step
  auto-skips only when the department has no articles **and** there is no `api`-mode assistant to search.
- Never show customers raw excerpts or file names from the assistant's knowledge files (they contain passwords/SQL for
  staff). Only the assistant's written answer, produced with its customer prompt, is shown.
- Knowledge base: articles belong to a company (or «عمومی») and optionally a department; guide page has company filter.
- Dashboard: 2×2 company tiles that expand into departments; simple recent-ticket list; no "امکانات ارسال"/working-hours cards;
  no "new ticket" button in the top bar (sidebar + dashboard only).
- Notifications: read ones disappear after 5 minutes (server filter + job).
- timeAgo never shows «۰ دقیقه پیش» (sub-90s → «لحظاتی پیش»).

Design:
- Light theme: white, slate greys, brand maroon. Dark theme: warm charcoal (not blue-black), page-wide red
  radial glow, coral accent, coral-gradient primary buttons with white text, muted maroon own-message bubbles —
  modelled on aiassist.softmiliac.com. Greys are CSS variables (`--slate-*`) remapped in `.dark`; light-only
  utilities are overridden in `index.css`; logos sit in `.logo-well` white boxes. Department colours are NOT used
  (icons/typography only). Per-company brand colours exist (`companies.color`).
- RTL everywhere; Persian digits via `faNum`; Jalali dates via `Intl fa-IR-u-ca-persian`. Titles use `<bdi>`.
- Never define React components inside other components (caused the settings-form focus-loss bug).

Ops/notifications:
- SLA uses business hours per company (department can override). First-response and resolve deadlines.
- SMS provider: Melli Payamak (pattern/bodyId send, templates in `notify.js` SMS_TEMPLATES and README) or Kavenegar.
  All SMS settings editable in admin panel (settings keys `sms_*`), env is fallback. Pattern texts contain no links
  (the provider rejects them); keep `SMS_TEMPLATES` and the README table identical.
- Melli Payamak auth: a set username means the web service (`rest.payamak-panel.com`, `BaseServiceNumber`, form fields; password field takes
  the panel password **or** the web-service API key), same as the owner's Zistino/clinic/CRM projects. The console token is a different key
  and is used only when no username is set.
- Admin panel also holds: status page link (`status_url`), AI assistant settings (`ai_chat_*`), OTP/password login toggles.

## 8. AI assistant integration (aiassist.softmiliac.com)

The assistant is a separate project: repo `RaminOmrani/AI-Help` (FastAPI, deployed from branch
`claude/ai-support-assistant-grtf7b`, same VPS, `/opt/aiassist`). Its `AGENTS.md` and `API.md` describe it. The PDF/Word
knowledge files live **only** there and are managed in its `/admin` panel; this project only *connects* to it. Settings → «دستیار هوشمند»:
- mode `api`: `POST ai_chat_api_url` with `{ messages:[{role,content}], message, history, stream:false, metadata:{source,user_name,company,company_slug,department,department_slug} }`,
  header `Authorization: Bearer <ai_chat_api_key>` and `X-API-Key`. Reply parsed from `reply | answer | response | output | text | message | content | choices[0].message.content | content[0].text`.
- Upstream limits to respect: replies up to ~12k characters, not streamed, allow ≥120s. It scopes the search by
  `company_slug`; our slugs `millionaire`, `crm`, `menuclub`, `shop-mojahaz` all resolve there (via `app/products.py` aliases).
  A new company needs a line in that file, otherwise the search runs over every product.
- Errors: customers get a generic Persian message; `/api/ai/test` returns the real cause for the admin (`AssistantError.detail`).
- mode `embed`: iframe of `ai_chat_url?embed=1&company=…&department=…`; CSP `frame-src` is extended dynamically; the assistant site must allow `frame-ancestors https://support.softmiliac.com`.
- Transcript is attached to the created ticket as an internal note (staff only).
- Connected in production (test passed 2026-12-22). The owner keeps every knowledge file visible to customers; the assistant's customer
  prompt forbids passwords and access codes (`_CUSTOMER_SECRETS_RULE` in its `app/prompts.py`). Never send `metadata.audience: internal` for customers.

## 9. Git / branches

- All work so far is on branch `claude/ticketing-system-softmiliac-2k9y92` (origin: github.com/RaminOmrani/TicketOnline).
  `main` only holds the initial empty commit. **Merge this branch into `main`** (or make it the default branch) if not done yet;
  until then deploy scripts and README point at this branch.
- Commit style: imperative summary + bullet list of user-visible changes (see `git log`). Each owner change-list
  item was implemented, built, smoke-tested, committed and pushed in one round.

## 10. Conventions when continuing

- Communicate with the owner in Persian; keep UI copy Persian and natural. Numbers in Persian digits in UI.
- Before pushing: `node --check` changed server files; `npx tsc --noEmit` + `npm run build` in `client/`;
  run `scripts/smoke-api.mjs` against a dev server; eyeball screenshots in both themes.
- Add settings: `DEFAULT_SETTINGS` (settings.js) → `settingsSchema` (admin.js) → `publicSettings()` if client needs it → `types.ts` + `config.tsx` fallback → AdminSettings UI.
- Add a column: `ensureColumn` in db.js; keep seeds idempotent.
- Customer-visible data goes through `shapeTicket/shapeMessage/shapeEvent` with the viewer — keep anonymisation there.
- Don't add department colours back; don't add a header "new ticket" button; don't put the composer on top.
- Keep README (Persian) and this file in sync with behaviour changes.

## 11. Open items / ideas not yet done

- Merge branch → `main`.
- Owner to upload remaining logos (done for all four) and set per-company colours if desired; CRM may reuse the Millionaire logo.
- Melli Payamak: connected, login-code pattern received in a real test; the other 4 patterns are still to be seen in a real ticket.
- AI assistant is connected; owner still checks the no-password answers as a customer and sets the product of every knowledge file.
- Optional future: agent-side AI reply suggestions, customer satisfaction reports per company, email inbound (reply-by-email), push notifications (PWA).
