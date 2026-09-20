import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { db } from '../db.js';
import { requireAuth, requireRole } from '../lib/auth.js';
import { validate, z, asyncHandler } from '../lib/validate.js';
import { getSetting } from '../lib/settings.js';

const router = Router();
router.use(requireAuth);

const chatLimiter = rateLimit({ windowMs: 10 * 60 * 1000, limit: 60, standardHeaders: true, legacyHeaders: false, message: { error: 'تعداد پیام‌ها بیش از حد مجاز است. چند دقیقه بعد دوباره تلاش کنید.' } });

const msgSchema = z.object({ role: z.enum(['user', 'assistant']), content: z.string().trim().min(1).max(4000) });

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
  if (!url) throw Object.assign(new Error('آدرس API دستیار تنظیم نشده است.'), { status: 503 });
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), 60_000);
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
      throw Object.assign(new Error('دستیار هوشمند در دسترس نیست. لطفاً تیکت ثبت کنید.'), { status: 502 });
    }
    const reply = extractReply(data);
    if (!reply) throw Object.assign(new Error('پاسخ دستیار قابل خواندن نبود.'), { status: 502 });
    return String(reply).trim();
  } catch (e) {
    if (e.name === 'AbortError') throw Object.assign(new Error('دستیار هوشمند دیر پاسخ داد. لطفاً دوباره تلاش کنید یا تیکت ثبت کنید.'), { status: 504 });
    throw e;
  } finally {
    clearTimeout(t);
  }
}

/* Customer/staff chat with the assistant before opening a ticket */
router.post(
  '/chat',
  chatLimiter,
  validate(z.object({ messages: z.array(msgSchema).min(1).max(60), company_id: z.number().int().optional(), department_id: z.number().int().optional() })),
  asyncHandler(async (req, res) => {
    if (!getSetting('ai_chat_enabled')) return res.status(403).json({ error: 'دستیار هوشمند غیرفعال است.' });
    if (getSetting('ai_chat_mode') !== 'api') return res.status(400).json({ error: 'دستیار در حالت Embed است.' });
    const maxTurns = Number(getSetting('ai_chat_max_turns')) || 8;
    const userTurns = req.body.messages.filter((m) => m.role === 'user').length;
    if (userTurns > maxTurns) return res.status(400).json({ error: `حداکثر ${maxTurns} پرسش در هر گفتگو. لطفاً تیکت ثبت کنید.`, limit_reached: true });
    const company = req.body.company_id ? db.prepare('SELECT id, name, slug FROM companies WHERE id = ?').get(req.body.company_id) : null;
    const department = req.body.department_id ? db.prepare('SELECT id, name, slug FROM departments WHERE id = ?').get(req.body.department_id) : null;
    const meta = { source: 'support-ticket', user_id: req.user.id, user_name: req.user.name, company: company?.name || null, company_slug: company?.slug || null, department: department?.name || null, department_slug: department?.slug || null };
    const reply = await askAssistant({ messages: req.body.messages, meta });
    res.json({ reply, turns_left: Math.max(0, maxTurns - userTurns) });
  })
);

/* Admin: connectivity test */
router.post('/test', requireRole('admin'), asyncHandler(async (req, res) => {
  const started = Date.now();
  const reply = await askAssistant({ messages: [{ role: 'user', content: 'سلام' }], meta: { source: 'support-ticket-test' } });
  res.json({ ok: true, reply: reply.slice(0, 300), ms: Date.now() - started });
}));

export default router;
