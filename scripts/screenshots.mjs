// Visual check: logs in as admin + customer (via API cookies) and screenshots key pages in light and dark
// theme into ./scratch-shots (git-ignored). Needs a running server that also serves the built client
// (cd client && npm run build; then node src/index.js in server/).
// Usage: [PLAYWRIGHT=/path/to/playwright/index.mjs] node scripts/screenshots.mjs [baseUrl] [adminEmail] [adminPassword] [customerMobile]
import fs from 'node:fs';
import path from 'node:path';

const PW = process.env.PLAYWRIGHT || '/opt/node22/lib/node_modules/playwright/index.mjs';
let chromium;
try {
  ({ chromium } = await import(PW));
} catch {
  try {
    ({ chromium } = await import('playwright'));
  } catch {
    console.error(`Playwright not found. Install it (npm i -D playwright) or set PLAYWRIGHT=/path/to/playwright/index.mjs (tried ${PW}).`);
    process.exit(2);
  }
}

const BASE = process.argv[2] || 'http://127.0.0.1:4000';
const ADMIN = process.argv[3] || process.env.ADMIN_EMAIL || 'admin@softmiliac.com';
const PASS = process.argv[4] || process.env.ADMIN_PASSWORD || 'Admin@12345';
const MOBILE = process.argv[5] || '09121112233';
const OUT = path.resolve('scratch-shots');
fs.mkdirSync(OUT, { recursive: true });

async function loginAdmin() {
  const res = await fetch(`${BASE}/api/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'XMLHttpRequest' }, body: JSON.stringify({ identifier: ADMIN, password: PASS }) });
  if (!res.ok) throw new Error(`admin login failed: ${res.status}`);
  return cookieFrom(res);
}
async function loginCustomer() {
  const h = { 'Content-Type': 'application/json', 'X-Requested-With': 'XMLHttpRequest' };
  const req = await fetch(`${BASE}/api/auth/otp/request`, { method: 'POST', headers: h, body: JSON.stringify({ identifier: MOBILE }) });
  const { dev_code } = await req.json();
  if (!dev_code) throw new Error('OTP dev_code missing — server must run with NODE_ENV=development');
  const ver = await fetch(`${BASE}/api/auth/otp/verify`, { method: 'POST', headers: h, body: JSON.stringify({ identifier: MOBILE, code: String(dev_code), name: 'مشتری تست', company: 'فروشگاه تست' }) });
  if (!ver.ok) throw new Error(`customer login failed: ${ver.status}`);
  return cookieFrom(ver);
}
function cookieFrom(res) {
  const c = (res.headers.getSetCookie?.() || []).find((x) => x.startsWith('ms_token='));
  if (!c) throw new Error('no ms_token cookie in response');
  return c.split(';')[0].slice('ms_token='.length);
}

/** First ticket id visible to this cookie (so the ticket page screenshot has content). */
async function firstTicketId(token) {
  const res = await fetch(`${BASE}/api/tickets?page=1`, { headers: { Cookie: `ms_token=${token}`, 'X-Requested-With': 'XMLHttpRequest' } });
  const data = await res.json().catch(() => ({}));
  return data.items?.[0]?.id || null;
}

const url = new URL(BASE);
const browser = await chromium.launch();
try {
  for (const who of ['admin', 'customer']) {
    const token = who === 'admin' ? await loginAdmin() : await loginCustomer();
    const ticketId = await firstTicketId(token);
    const pages = who === 'admin'
      ? ['/', '/tickets', ticketId && `/tickets/${ticketId}`, '/kb', '/admin/settings', '/admin/kb', '/admin/companies'].filter(Boolean)
      : ['/', '/tickets', ticketId && `/tickets/${ticketId}`, '/tickets/new', '/kb'].filter(Boolean);
    for (const theme of ['light', 'dark']) {
      const ctx = await browser.newContext({ viewport: { width: 1400, height: 900 }, deviceScaleFactor: 1, colorScheme: theme, locale: 'fa-IR' });
      await ctx.addCookies([{ name: 'ms_token', value: token, domain: url.hostname, path: '/' }]);
      // the app stores the chosen theme in localStorage; set it before the first paint
      await ctx.addInitScript((t) => {
        try {
          localStorage.setItem('theme', t);
        } catch {}
      }, theme);
      const page = await ctx.newPage();
      for (const p of pages) {
        await page.goto(BASE + p, { waitUntil: 'networkidle' });
        await page.waitForTimeout(400);
        const name = `${who}-${theme}-${p === '/' ? 'dashboard' : p.replace(/^\//, '').replace(/[\/?=&]+/g, '_')}.png`;
        await page.screenshot({ path: path.join(OUT, name), fullPage: true });
        console.log('  saved', name);
      }
      await ctx.close();
    }
  }
} finally {
  await browser.close();
}
console.log(`\nscreenshots in ${OUT}`);
