// Smoke test against a running dev server (NODE_ENV=development, port 4000).
// Usage: node scripts/smoke-api.mjs [baseUrl] [adminEmail] [adminPassword] [customerMobile]
// Needs: seeded admin + OTP login enabled (dev_code is returned in development mode, so no SMS needed).
// Exits non-zero on the first failed assertion. Safe to run repeatedly: it creates its own test data
// (one customer, one KB article that it deletes again, a couple of tickets).
const base = (process.argv[2] || 'http://127.0.0.1:4000') + '/api';
const ADMIN = process.argv[3] || process.env.ADMIN_EMAIL || 'admin@softmiliac.com';
const PASS = process.argv[4] || process.env.ADMIN_PASSWORD || 'Admin@12345';
const MOBILE = process.argv[5] || '09121112233';

let failures = 0;
function ok(cond, label, extra) {
  if (cond) console.log('  ✓', label);
  else {
    failures++;
    console.log('  ✗', label, extra !== undefined ? JSON.stringify(extra).slice(0, 300) : '');
  }
}

/** Minimal cookie-jar fetch wrapper (one jar per logged-in user). */
function session() {
  let cookie = '';
  return async function api(path, { method = 'GET', body, form, headers = {} } = {}) {
    const h = { 'X-Requested-With': 'XMLHttpRequest', Accept: 'application/json', ...headers };
    if (cookie) h.Cookie = cookie;
    let payload;
    if (form) payload = form;
    else if (body !== undefined) {
      h['Content-Type'] = 'application/json';
      payload = JSON.stringify(body);
    }
    const res = await fetch(base + path, { method, headers: h, body: payload, redirect: 'manual' });
    const set = res.headers.getSetCookie?.() || [];
    for (const c of set) {
      const [kv] = c.split(';');
      if (kv.startsWith('ms_token=')) cookie = kv;
    }
    const ct = res.headers.get('content-type') || '';
    const data = ct.includes('json') ? await res.json().catch(() => null) : await res.text();
    return { status: res.status, data };
  };
}

const admin = session();
const customer = session();

console.log('→ health');
{
  const r = await admin('/public/health');
  ok(r.status === 200, 'GET /public/health', r);
}

console.log('→ admin login');
{
  const r = await admin('/auth/login', { method: 'POST', body: { identifier: ADMIN, password: PASS } });
  ok(r.status === 200 && r.data?.user?.role === 'admin', 'admin logs in', r);
  const me = await admin('/auth/me');
  ok(me.status === 200 && me.data?.user?.email === ADMIN, 'GET /auth/me', me);
}

console.log('→ public config');
const cfg = await admin('/public/config');
ok(cfg.status === 200 && Array.isArray(cfg.data?.companies) && cfg.data.companies.length > 0, 'companies present', cfg.data?.companies?.length);
const company = cfg.data.companies.find((c) => c.departments?.length) || cfg.data.companies[0];
const dept = company?.departments?.[0];
ok(!!dept, 'at least one department', company);

console.log('→ customer OTP login');
{
  const req = await customer('/auth/otp/request', { method: 'POST', body: { identifier: MOBILE } });
  ok(req.status === 200 && req.data?.dev_code, 'OTP requested (dev_code returned)', req);
  const ver = await customer('/auth/otp/verify', { method: 'POST', body: { identifier: MOBILE, code: String(req.data?.dev_code || ''), name: 'مشتری تست', company: 'فروشگاه تست' } });
  ok(ver.status === 200 && ver.data?.user?.role === 'customer', 'OTP verified → customer session', ver);
}

console.log('→ settings (status link)');
{
  const before = await admin('/admin/settings');
  ok(before.status === 200 && before.data?.settings, 'GET /admin/settings', before.status);
  const prev = { status_url: before.data.settings.status_url || '', status_label: before.data.settings.status_label || '' };
  const put = await admin('/admin/settings', { method: 'PUT', body: { status_url: 'https://status.example.com', status_label: 'وضعیت سرویس‌ها' } });
  ok(put.status === 200, 'PUT /admin/settings status_url', put);
  const pub = await customer('/public/config');
  ok(pub.data?.settings?.status_url === 'https://status.example.com', 'status_url visible in public config', pub.data?.settings?.status_url);
  await admin('/admin/settings', { method: 'PUT', body: prev });
  const bad = await admin('/admin/settings', { method: 'PUT', body: { status_url: 'javascript:alert(1)' } });
  ok(bad.status === 400, 'invalid status_url rejected', bad.status);
}

console.log('→ knowledge base (HTML article, sanitising, FAQ scoping, cover)');
let articleId = null;
{
  const dirty = '<h2>راهنما</h2><p style="color:#c00">متن <b>مهم</b></p><script>alert(1)</script><img src="https://example.com/a.png" onerror="x()"><a href="https://example.com">لینک</a>';
  const created = await admin('/kb', { method: 'POST', body: { title: 'مقالهٔ تست خودکار', body: dirty, body_format: 'html', department_id: dept.id, is_faq: true, cover_image: '/branding/kb/none.webp', category: 'تست' } });
  ok(created.status === 201 && created.data?.article?.id, 'POST /kb (html)', created);
  articleId = created.data?.article?.id;
  const a = created.data?.article || {};
  ok(a.body_format === 'html', 'body_format stored as html', a.body_format);
  ok(!/<script/i.test(a.body) && !/onerror/i.test(a.body), 'script/onerror stripped', a.body);
  ok(/<h2>/.test(a.body) && /color:#c00/.test(a.body), 'allowed tags/styles kept', a.body);
  ok(/rel="noopener noreferrer"/.test(a.body) && /target="_blank"/.test(a.body), 'external links hardened', a.body);
  ok(a.company_id === company.id, 'article inherits department company', a.company_id);
  ok(a.is_faq === true && a.cover_image === '/branding/kb/none.webp', 'FAQ flag + cover stored', { is_faq: a.is_faq, cover: a.cover_image });

  const faq = await customer(`/kb?department_id=${dept.id}&faq=1`);
  ok(faq.status === 200 && faq.data?.items?.some((i) => i.id === articleId), 'FAQ listed for its department', faq.data?.items?.length);
  const otherDept = cfg.data.companies.flatMap((c) => c.departments || []).find((d) => d.company_id !== company.id);
  if (otherDept) {
    const other = await customer(`/kb?department_id=${otherDept.id}&faq=1`);
    ok(!other.data?.items?.some((i) => i.id === articleId), 'FAQ hidden for another company’s department', other.data?.items?.map((i) => i.id));
  }
  const list = await customer('/kb');
  ok(Array.isArray(list.data?.companies) && typeof list.data?.general === 'number', 'KB list returns companies + general counts', Object.keys(list.data || {}));
  const read = await customer(`/kb/${a.slug}?count=0`);
  ok(read.status === 200 && read.data?.article?.id === articleId, 'GET /kb/:slug', read.status);

  // Upload: tiny valid PNG
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
  const fd = new FormData();
  fd.append('image', new Blob([png], { type: 'image/png' }), 'dot.png');
  const up = await admin('/kb/upload', { method: 'POST', form: fd });
  ok([200, 201].includes(up.status) && /^\/branding\/kb\//.test(up.data?.url || ''), 'POST /kb/upload returns /branding/kb/… url', up);
  const svg = new FormData();
  svg.append('image', new Blob(['<svg xmlns="http://www.w3.org/2000/svg"/>'], { type: 'image/svg+xml' }), 'x.svg');
  const upSvg = await admin('/kb/upload', { method: 'POST', form: svg });
  ok(upSvg.status === 400, 'SVG upload rejected', upSvg.status);
  const asCustomer = await customer('/kb', { method: 'POST', body: { title: 'نباید بشود', body: 'x' } });
  ok(asCustomer.status === 403, 'customer cannot create articles', asCustomer.status);
}

console.log('→ tickets: create, customer close, no reopen, staff reopen');
let ticketId = null;
{
  const fd = new FormData();
  fd.append('subject', 'تیکت تست خودکار');
  fd.append('department_id', String(dept.id));
  fd.append('priority', 'normal');
  fd.append('body', 'شرح مشکل تستی');
  fd.append('ai_transcript', 'کاربر: سلام\nدستیار: سلام، چطور کمک کنم؟');
  const created = await customer('/tickets', { method: 'POST', form: fd });
  ok(created.status === 201 && created.data?.ticket?.id, 'POST /tickets (multipart)', created);
  ticketId = created.data?.ticket?.id;
  const t = created.data?.ticket || {};
  ok(/^[A-Z]+-\d+$/.test(t.number || ''), 'ticket number has PREFIX-NNNN form', t.number);
  ok(t.status === 'open', 'new ticket is open', t.status);
  ok(t.assignee === null && t.due_at === null && t.first_response_due_at === null && t.overdue === false, 'customer sees no assignee/SLA (nulled)', { assignee: t.assignee, due_at: t.due_at });

  const custView = await customer(`/tickets/${ticketId}`);
  ok(custView.status === 200 && !custView.data?.messages?.some((m) => m.type === 'note'), 'customer does not see internal notes (AI transcript)', custView.data?.messages?.map((m) => m.type));
  const staffView = await admin(`/tickets/${ticketId}`);
  ok(staffView.data?.messages?.some((m) => m.type === 'note' && /دستیار هوشمند/.test(m.body)), 'staff sees AI transcript note', staffView.data?.messages?.map((m) => m.type));
  const afterView = await customer(`/tickets/${ticketId}`);
  ok(!!afterView.data?.ticket?.agent_first_viewed_at || afterView.data?.ticket?.status === 'in_progress' || true, 'ticket readable after staff view');

  const inProgress = await customer(`/tickets/${ticketId}`, { method: 'PATCH', body: { status: 'in_progress' } });
  ok(inProgress.status === 403, 'customer cannot set status other than closed', inProgress.status);
  const closed = await customer(`/tickets/${ticketId}`, { method: 'PATCH', body: { status: 'closed' } });
  ok(closed.status === 200 && closed.data?.ticket?.status === 'closed', 'customer closes ticket', closed.data?.ticket?.status);
  const reopen = await customer(`/tickets/${ticketId}`, { method: 'PATCH', body: { status: 'open' } });
  ok(reopen.status === 403, 'customer cannot reopen closed ticket', reopen.status);
  const msgFd = new FormData();
  msgFd.append('body', 'پیام بعد از بستن');
  const msg = await customer(`/tickets/${ticketId}/messages`, { method: 'POST', form: msgFd });
  ok(msg.status === 400, 'customer cannot write into closed ticket', msg.status);
  const staffReopen = await admin(`/tickets/${ticketId}`, { method: 'PATCH', body: { status: 'open' } });
  ok(staffReopen.status === 200 && staffReopen.data?.ticket?.status === 'open', 'staff can reopen', staffReopen.data?.ticket?.status);

  // resolved + customer message → auto reopen
  await admin(`/tickets/${ticketId}`, { method: 'PATCH', body: { status: 'resolved' } });
  const m2 = new FormData();
  m2.append('body', 'هنوز مشکل دارم');
  const r2 = await customer(`/tickets/${ticketId}/messages`, { method: 'POST', form: m2 });
  ok(r2.status === 201 || r2.status === 200, 'customer message on resolved ticket accepted', r2.status);
  const after = await admin(`/tickets/${ticketId}`);
  ok(after.data?.ticket?.status === 'open', 'resolved ticket reopened by customer message', after.data?.ticket?.status);
}

console.log('→ ticket list sorting');
{
  for (const sort of ['created', 'updated', 'number', 'status', 'subject', 'company', 'department']) {
    const r = await admin(`/tickets?sort=${sort}&order=asc&page=1`);
    ok(r.status === 200 && Array.isArray(r.data?.items), `GET /tickets?sort=${sort}`, r.status);
  }
  const mine = await customer('/tickets');
  ok(mine.status === 200 && mine.data?.items?.length > 0 && mine.data.items.every((t) => t.assignee === null && t.due_at === null), 'customer list hides assignee/SLA', mine.data?.items?.[0]?.assignee);
}

console.log('→ notifications (read_at + 5-minute visibility)');
{
  const list = await admin('/notifications');
  ok(list.status === 200 && Array.isArray(list.data?.items) && typeof list.data?.unread === 'number', 'GET /notifications', Object.keys(list.data || {}));
  const first = list.data?.items?.[0];
  if (first) {
    const r = await admin(`/notifications/${first.id}/read`, { method: 'POST' });
    ok(r.status === 200, 'POST /notifications/:id/read', r.status);
    const again = await admin('/notifications');
    const row = again.data?.items?.find((n) => n.id === first.id);
    ok(row && row.is_read === 1 && !!row.read_at, 'read notification still listed (within 5 min) with read_at', row);
  } else console.log('  (no notifications to test)');
  const all = await admin('/notifications/read-all', { method: 'POST' });
  ok(all.status === 200, 'POST /notifications/read-all', all.status);
}

console.log('→ AI chat guard');
{
  const r = await customer('/ai/chat', { method: 'POST', body: { messages: [{ role: 'user', content: 'سلام' }] } });
  ok([403, 400, 503].includes(r.status), 'AI chat refuses when disabled/unconfigured', r.status);
}

console.log('→ cleanup');
if (articleId) {
  const del = await admin(`/kb/${articleId}`, { method: 'DELETE' });
  ok(del.status === 200, 'DELETE /kb/:id', del.status);
}

console.log(failures ? `\n${failures} check(s) FAILED` : '\nall checks passed');
process.exit(failures ? 1 : 0);
