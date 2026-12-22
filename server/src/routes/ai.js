import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { db } from '../db.js';
import { requireAuth, requireRole } from '../lib/auth.js';
import { validate, z, asyncHandler } from '../lib/validate.js';
import { getSetting } from '../lib/settings.js';

const router = Router();
router.use(requireAuth);

const chatLimiter = rateLimit({ windowMs: 10 * 60 * 1000, limit: 60, standardHeaders: true, legacyHeaders: false, message: { error: 'تعداد پیام‌ها بیش از حد مجاز است. چند دقیقه بعد دوباره تلاش کنید.' } });

// The assistant answers with up to 4000 tokens, so its own turns (sent back as history) need far more room than the customer's.
const msgSchema = z.discriminatedUnion('role', [
  z.object({ role: z.literal('user'), content: z.string().trim().min(1).max(4000, 'متن پرسش بیش از حد طولانی است.') }),
  z.object({ role: z.literal('assistant'), content: z.string().trim().min(1).max(40000) }),
]);

/** Replies are not streamed: the model may think for tens of seconds (aiassist's API.md asks for ≥120s). */
const TIMEOUT_MS = 120_000;

/** `message` is safe for customers; `detail` tells the admin what to fix (shown only by /ai/test). */
class AssistantError extends Error {
  constructor(status, message, detail) {
    super(message);
    this.status = status;
    this.detail = detail || message;
  }
}
const UNAVAILABLE = 'دستیار هوشمند در دسترس نیست. لطفاً تیکت ثبت کنید.';

function upstreamDetail(status, data) {
  const said = typeof data === 'string' ? '' : [data?.detail, data?.error].find((v) => typeof v === 'string') || '';
  if (status === 401 || status === 403) return `کلید API پذیرفته نشد (خطای ${status}). کلید باید عیناً یکی از کلیدهای INTEGRATION_API_KEYS روی سرور دستیار باشد. ${said}`.trim();
  if (status === 404 || status === 405) return `آدرس API درست نیست (خطای ${status}). نمونه درست: https://aiassist.softmiliac.com/api/chat`;
  return `سرور دستیار خطای ${status} داد. ${said}`.trim();
}

/** Pull a reply out of whatever shape the assistant backend returns. */
function extractReply(data) {
  if (!data) return null;
  if (typeof data === 'string') return data;
  for (const k of ['reply', 'answer', 'response', 'output', 'text', 'message', 'content', 'result']) {
    const v = data[k];
    if (typeof v === 'string' && v.trim()) return v;
    if (v && typeof v === 'object' && typeof v.content === 'string') return v.content;
  }
  const c = data.choices?.[0];
  if (c?.message?.content) return c.message.content;
  if (typeof c?.text === 'string') return c.text;
  if (Array.isArray(data.content) && data.content[0]?.text) return data.content[0].text; // Anthropic messages shape
  return null;
}

async function askAssistant({ messages, meta }) {
  const url = getSetting('ai_chat_api_url');
  const key = getSetting('ai_chat_api_key');
  if (!url) throw new AssistantError(503, UNAVAILABLE, 'آدرس API دستیار تنظیم نشده است.');
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(url, {
      method: 'POST',
      signal: ctrl.signal,
      headers: { 'Content-Type': 'application/json', Accept: 'application/json', ...(key ? { Authorization: `Bearer ${key}`, 'X-API-Key': key } : {}) },
      body: JSON.stringify({
        messages,
        message: messages[messages.length - 1]?.content, // for backends that take a single prompt + history
        history: messages.slice(0, -1),
        stream: false,
        metadata: meta,
        ...meta,
      }),
    });
    const ct = res.headers.get('content-type') || '';
    const data = ct.includes('application/json') ? await res.json().catch(() => null) : await res.text();
    if (!res.ok) {
      console.error('[ai] backend error', res.status, typeof data === 'string' ? data.slice(0, 300) : data);
      if (res.status === 429) throw new AssistantError(429, 'دستیار هوشمند الان شلوغ است. کمی بعد دوباره بپرسید یا تیکت ثبت کنید.', upstreamDetail(429, data));
      throw new AssistantError(502, UNAVAILABLE, upstreamDetail(res.status, data));
    }
    const reply = extractReply(data);
    if (!reply) throw new AssistantError(502, UNAVAILABLE, 'پاسخ دستیار قابل خواندن نبود (کلید reply در پاسخ نیست).');
    // grounded === false → nothing in the knowledge files matched the question
    return { reply: String(reply).trim(), grounded: data?.grounded !== false };
  } catch (e) {
    if (e instanceof AssistantError) throw e;
    if (e.name === 'AbortError') throw new AssistantError(504, 'دستیار هوشمند دیر پاسخ داد. لطفاً دوباره تلاش کنید یا تیکت ثبت کنید.');
    const code = e.cause?.code || e.code || e.message;
    console.error('[ai] request failed:', code);
    throw new AssistantError(502, UNAVAILABLE, `اتصال به ${url} برقرار نشد (${code}).`);
  } finally {
    clearTimeout(t);
  }
}

/* Customer/staff chat with the assistant before opening a ticket */
router.post(
  '/chat',
  chatLimiter,
  validate(z.object({ messages: z.array(msgSchema).min(1).max(120), company_id: z.number().int().optional(), department_id: z.number().int().optional() })),
  asyncHandler(async (req, res) => {
    if (!getSetting('ai_chat_enabled')) return res.status(403).json({ error: 'دستیار هوشمند غیرفعال است.' });
    if (getSetting('ai_chat_mode') !== 'api') return res.status(400).json({ error: 'دستیار در حالت Embed است.' });
    const maxTurns = Number(getSetting('ai_chat_max_turns')) || 8;
    const userTurns = req.body.messages.filter((m) => m.role === 'user').length;
    if (userTurns > maxTurns) return res.status(400).json({ error: `حداکثر ${maxTurns} پرسش در هر گفتگو. لطفاً تیکت ثبت کنید.`, limit_reached: true });
    const company = req.body.company_id ? db.prepare('SELECT id, name, slug FROM companies WHERE id = ?').get(req.body.company_id) : null;
    const department = req.body.department_id ? db.prepare('SELECT id, name, slug FROM departments WHERE id = ?').get(req.body.department_id) : null;
    const meta = { source: 'support-ticket', user_id: req.user.id, user_name: req.user.name, company: company?.name || null, company_slug: company?.slug || null, department: department?.name || null, department_slug: department?.slug || null };
    try {
      const { reply, grounded } = await askAssistant({ messages: req.body.messages, meta });
      res.json({ reply, grounded, turns_left: Math.max(0, maxTurns - userTurns) });
    } catch (e) {
      if (!(e instanceof AssistantError)) throw e;
      res.status(e.status).json({ error: e.message }); // the global handler would hide 5xx messages
    }
  })
);

/* Admin: connectivity test */
router.post('/test', requireRole('admin'), asyncHandler(async (req, res) => {
  const started = Date.now();
  try {
    const { reply } = await askAssistant({ messages: [{ role: 'user', content: 'سلام' }], meta: { source: 'support-ticket-test' } });
    res.json({ ok: true, reply: reply.slice(0, 300), ms: Date.now() - started });
  } catch (e) {
    if (!(e instanceof AssistantError)) throw e;
    res.status(e.status).json({ error: e.detail });
  }
}));

export default router;
