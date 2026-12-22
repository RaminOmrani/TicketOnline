// AI-assistant integration test. Start the dev server and scripts/mock-ai.mjs (port 4999) first.
// Usage: node scripts/smoke-ai.mjs [baseUrl] [adminEmail] [adminPassword] [mockUrl] [mockKey]
// Configures the assistant (api mode → mock), checks /api/ai/test and /api/ai/chat incl. turn limit,
// then restores the previous settings.
const base = (process.argv[2] || 'http://127.0.0.1:4000') + '/api';
const ADMIN = process.argv[3] || process.env.ADMIN_EMAIL || 'admin@softmiliac.com';
const PASS = process.argv[4] || process.env.ADMIN_PASSWORD || 'Admin@12345';
const MOCK_URL = process.argv[5] || 'http://127.0.0.1:4999/chat';
const MOCK_KEY = process.argv[6] || process.env.MOCK_AI_KEY || 'test-key';

let failures = 0;
const ok = (c, label, extra) => {
  if (c) console.log('  ✓', label);
  else {
    failures++;
    console.log('  ✗', label, extra !== undefined ? JSON.stringify(extra).slice(0, 300) : '');
  }
};

let cookie = '';
async function api(path, { method = 'GET', body } = {}) {
  const h = { 'X-Requested-With': 'XMLHttpRequest', Accept: 'application/json' };
  if (cookie) h.Cookie = cookie;
  if (body !== undefined) h['Content-Type'] = 'application/json';
  const res = await fetch(base + path, { method, headers: h, body: body === undefined ? undefined : JSON.stringify(body) });
  for (const c of res.headers.getSetCookie?.() || []) if (c.startsWith('ms_token=')) cookie = c.split(';')[0];
  return { status: res.status, data: await res.json().catch(() => null) };
}

const login = await api('/auth/login', { method: 'POST', body: { identifier: ADMIN, password: PASS } });
ok(login.status === 200, 'admin login', login);

const before = await api('/admin/settings');
const keys = ['ai_chat_enabled', 'ai_chat_mode', 'ai_chat_api_url', 'ai_chat_api_key', 'ai_chat_max_turns', 'ai_chat_name'];
const prev = Object.fromEntries(keys.map((k) => [k, before.data?.settings?.[k]]));

console.log('→ disabled → chat refused');
await api('/admin/settings', { method: 'PUT', body: { ai_chat_enabled: false } });
{
  const r = await api('/ai/chat', { method: 'POST', body: { messages: [{ role: 'user', content: 'سلام' }] } });
  ok(r.status === 403, 'chat 403 when disabled', r.status);
  const pub = await api('/public/config');
  ok(pub.data?.settings?.ai_chat?.enabled === false, 'public config reports ai_chat.enabled=false', pub.data?.settings?.ai_chat);
}

console.log('→ enable in api mode against mock');
{
  const put = await api('/admin/settings', { method: 'PUT', body: { ai_chat_enabled: true, ai_chat_mode: 'api', ai_chat_api_url: MOCK_URL, ai_chat_api_key: MOCK_KEY, ai_chat_max_turns: 2, ai_chat_name: 'دستیار تست' } });
  ok(put.status === 200, 'PUT ai settings', put);
  const pub = await api('/public/config');
  ok(pub.data?.settings?.ai_chat?.enabled === true && pub.data.settings.ai_chat.mode === 'api', 'public config exposes enabled api mode', pub.data?.settings?.ai_chat);
  ok(pub.data?.settings?.ai_chat?.api_key === undefined && JSON.stringify(pub.data?.settings).includes(MOCK_KEY) === false, 'api key not leaked to public config');

  const test = await api('/ai/test', { method: 'POST', body: {} });
  ok(test.status === 200 && test.data?.ok && /پاسخ آزمایشی/.test(test.data?.reply || ''), 'POST /ai/test reaches mock', test);

  const cfg = await api('/public/config');
  const company = cfg.data?.companies?.find((c) => c.departments?.length);
  const dept = company?.departments?.[0];
  const chat = await api('/ai/chat', { method: 'POST', body: { messages: [{ role: 'user', content: 'سایت باز نمی‌شود' }], company_id: company?.id, department_id: dept?.id } });
  ok(chat.status === 200 && typeof chat.data?.reply === 'string', 'POST /ai/chat returns reply', chat);
  ok(chat.data?.reply?.includes(company?.name) && chat.data?.reply?.includes(dept?.name), 'company/department metadata forwarded', chat.data?.reply);
  ok(chat.data?.turns_left === 1, 'turns_left counted', chat.data?.turns_left);

  const over = await api('/ai/chat', {
    method: 'POST',
    body: { messages: [{ role: 'user', content: '۱' }, { role: 'assistant', content: 'a' }, { role: 'user', content: '۲' }, { role: 'assistant', content: 'b' }, { role: 'user', content: '۳' }] },
  });
  ok(over.status === 400 && over.data?.limit_reached === true, 'turn limit enforced', over);

  // aiassist replies can be ~12k characters and come back as history on the next question
  const long = await api('/ai/chat', { method: 'POST', body: { messages: [{ role: 'user', content: '۱' }, { role: 'assistant', content: 'گام '.repeat(3000) }, { role: 'user', content: '۲' }] } });
  ok(long.status === 200, 'follow-up after a very long reply accepted', long);

  await api('/admin/settings', { method: 'PUT', body: { ai_chat_api_key: 'wrong-key' } });
  const bad = await api('/ai/chat', { method: 'POST', body: { messages: [{ role: 'user', content: 'x' }] } });
  ok(bad.status === 502 && /تیکت ثبت کنید/.test(bad.data?.error || ''), 'backend 401 → 502 with a customer-safe message', bad);
  const badTest = await api('/ai/test', { method: 'POST', body: {} });
  ok(badTest.status === 502 && /کلید API/.test(badTest.data?.error || ''), 'admin test names the real cause', badTest);
}

console.log('→ embed mode');
{
  await api('/admin/settings', { method: 'PUT', body: { ai_chat_mode: 'embed', ai_chat_url: 'https://aiassist.softmiliac.com/chat' } });
  const pub = await api('/public/config');
  ok(pub.data?.settings?.ai_chat?.mode === 'embed' && pub.data.settings.ai_chat.url === 'https://aiassist.softmiliac.com/chat', 'embed url exposed', pub.data?.settings?.ai_chat);
  const r = await api('/ai/chat', { method: 'POST', body: { messages: [{ role: 'user', content: 'x' }] } });
  ok(r.status === 400, 'chat proxy refused in embed mode', r.status);
  const page = await fetch(base.replace(/\/api$/, '/'), { headers: { Accept: 'text/html' } });
  const csp = page.headers.get('content-security-policy') || '';
  ok(/frame-src[^;]*aiassist\.softmiliac\.com/.test(csp), 'CSP frame-src includes embed origin', csp.match(/frame-src[^;]*/)?.[0]);
}

console.log('→ restore settings');
{
  const body = Object.fromEntries(Object.entries(prev).filter(([, v]) => v !== undefined));
  const r = await api('/admin/settings', { method: 'PUT', body });
  ok(r.status === 200, 'previous AI settings restored', r.status);
}

console.log(failures ? `\n${failures} check(s) FAILED` : '\nall checks passed');
process.exit(failures ? 1 : 0);
