import nodemailer from 'nodemailer';
import { db } from '../db.js';
import { config } from '../config.js';
import { getSetting } from './settings.js';
import { emitToUser } from './realtime.js';

let transporter = null;
function getTransporter() {
  if (transporter !== null) return transporter;
  if (!config.smtp.host) {
    transporter = false;
    return transporter;
  }
  transporter = nodemailer.createTransport({
    host: config.smtp.host,
    port: config.smtp.port,
    secure: config.smtp.secure,
    auth: config.smtp.user ? { user: config.smtp.user, pass: config.smtp.pass } : undefined,
  });
  return transporter;
}

export const emailEnabled = () => !!config.smtp.host;

/**
 * Effective SMS configuration: values saved in the admin panel (settings table)
 * take precedence over environment variables, so nothing needs to be edited in .env.
 */
export function smsConfig() {
  const s = (k) => {
    const v = getSetting(k);
    return v === undefined || v === null ? '' : String(v).trim();
  };
  const tplSaved = getSetting('sms_templates') || {};
  const templates = {};
  for (const k of Object.keys(config.sms.templates || {})) templates[k] = String(tplSaved[k] || config.sms.templates[k] || '').trim();
  return {
    provider: s('sms_provider') || config.sms.provider || '',
    apiKey: s('sms_api_key') || config.sms.apiKey || '',
    username: s('sms_username') || config.sms.username || '',
    password: s('sms_password') || config.sms.password || '',
    sender: s('sms_sender') || config.sms.sender || '',
    templates,
  };
}

export const smsEnabled = () => {
  const c = smsConfig();
  if (c.provider === 'kavenegar') return !!c.apiKey;
  if (c.provider === 'melipayamak') return !!c.apiKey || !!(c.username && c.password); // username + apiKey is fine too
  return false;
};

function escapeHtml(s = '') {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

export function emailLayout({ title, intro, body, cta, ctaUrl, footer }) {
  const brand = getSetting('brand_color') || '#A31A1A';
  const company = getSetting('company_name') || 'میلیونر';
  return `<!doctype html><html lang="fa" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"></head>
<body style="margin:0;background:#f3f4f6;font-family:Tahoma,'Segoe UI',Arial,sans-serif;direction:rtl">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#f3f4f6;padding:24px 8px">
<tr><td align="center">
<table role="presentation" width="600" cellspacing="0" cellpadding="0" style="max-width:600px;width:100%;background:#fff;border-radius:16px;overflow:hidden;box-shadow:0 2px 12px rgba(0,0,0,.06)">
<tr><td style="background:${brand};padding:22px 28px;color:#fff;font-size:20px;font-weight:bold">${escapeHtml(company)} — مرکز پشتیبانی</td></tr>
<tr><td style="padding:28px;color:#111827;font-size:15px;line-height:1.9">
<h2 style="margin:0 0 12px;font-size:18px">${escapeHtml(title)}</h2>
${intro ? `<p style="margin:0 0 14px;color:#374151">${escapeHtml(intro)}</p>` : ''}
${body ? `<div style="background:#f9fafb;border:1px solid #e5e7eb;border-radius:12px;padding:16px;margin:0 0 18px;white-space:pre-wrap">${escapeHtml(body)}</div>` : ''}
${cta && ctaUrl ? `<p style="margin:0 0 6px"><a href="${ctaUrl}" style="display:inline-block;background:${brand};color:#fff;text-decoration:none;padding:12px 22px;border-radius:10px;font-weight:bold">${escapeHtml(cta)}</a></p>` : ''}
${footer ? `<p style="margin:18px 0 0;color:#6b7280;font-size:13px">${escapeHtml(footer)}</p>` : ''}
</td></tr>
<tr><td style="padding:16px 28px;background:#f9fafb;color:#9ca3af;font-size:12px;text-align:center">این ایمیل به‌صورت خودکار از سامانه پشتیبانی ${escapeHtml(company)} ارسال شده است. لطفاً به آن پاسخ ندهید.</td></tr>
</table></td></tr></table></body></html>`;
}

export async function sendEmail(to, subject, html, text) {
  if (!to) return false;
  const t = getTransporter();
  if (!t) {
    if (!config.isProd) console.log(`[email:disabled] to=${to} subject=${subject}`);
    return false;
  }
  try {
    await t.sendMail({ from: config.smtp.from, to, subject, html, text });
    return true;
  } catch (e) {
    console.error('email send failed:', e.message);
    return false;
  }
}

/* ------------------------------------------------------------------ */
/*  SMS                                                                */
/*                                                                     */
/*  sendSms(mobile, text)                      → plain text message    */
/*  sendSms(mobile, text, { template, args })  → pattern/template send */
/*                                                                     */
/*  Template keys map to env vars SMS_TPL_<KEY> holding the pattern    */
/*  (bodyId) number approved in the provider panel. When a template id */
/*  is missing the plain text is sent instead (needs a dedicated line).*/
/* ------------------------------------------------------------------ */
// No links here: the provider rejects patterns that contain one. Customers are told where to go in words.
export const SMS_TEMPLATES = {
  otp: { env: 'SMS_TPL_OTP', args: ['کد'], text: 'کد ورود شما به پشتیبانی میلیونر: {0}\nاعتبار کد ۵ دقیقه است.' },
  ticket_created: { env: 'SMS_TPL_TICKET_CREATED', args: ['شماره تیکت'], text: 'میلیونر\nتیکت شما با شماره {0} ثبت شد. کارشناسان ما در اسرع وقت پاسخ می‌دهند.\nپیگیری از بخش «سوابق تیکت‌ها» در سامانه پشتیبانی میلیونر' },
  ticket_reply: { env: 'SMS_TPL_TICKET_REPLY', args: ['شماره تیکت'], text: 'میلیونر\nپاسخ جدیدی برای تیکت {0} ثبت شد.\nبرای مشاهده پاسخ وارد سامانه پشتیبانی میلیونر شوید.' },
  ticket_resolved: { env: 'SMS_TPL_TICKET_RESOLVED', args: ['شماره تیکت'], text: 'میلیونر\nتیکت {0} حل شد. لطفاً در سامانه پشتیبانی به کیفیت پاسخ‌گویی امتیاز دهید.' },
  ticket_assigned: { env: 'SMS_TPL_TICKET_ASSIGNED', args: ['شماره تیکت'], text: 'میلیونر\nتیکت {0} به شما تخصیص یافت. لطفاً در سامانه پشتیبانی بررسی کنید.' },
};

function templateId(key) {
  const t = SMS_TEMPLATES[key];
  if (!t) return null;
  const v = smsConfig().templates[key] || process.env[t.env];
  return v ? String(v).trim() : null;
}

/** Melli Payamak args must be single-line and free of ';' (REST separator). */
function cleanArg(a) {
  return String(a ?? '').replace(/[\r\n;]+/g, ' ').trim().slice(0, 60);
}

async function sendKavenegar(mobile, text) {
  const c = smsConfig();
  const url = `https://api.kavenegar.com/v1/${encodeURIComponent(c.apiKey)}/sms/send.json`;
  const params = new URLSearchParams({ receptor: mobile, message: text });
  if (c.sender) params.set('sender', c.sender);
  const res = await fetch(url, { method: 'POST', body: params, headers: { 'Content-Type': 'application/x-www-form-urlencoded' } });
  if (res.ok) return;
  const data = await res.json().catch(() => ({}));
  throw new Error(data.return?.message || `خطای ${res.status}`);
}

/** Console API: only a recId means "sent". `status` carries the reason when it was not. */
function consoleResult(res, data, label) {
  if (res.ok && Number(data.recId) > 0) return;
  console.error(`melipayamak ${label} failed:`, res.status, data);
  throw new Error([data.status, data.message, data.error].find((v) => typeof v === 'string' && v.trim()) || `خطای ${res.status}`);
}

/** Web-service error codes (same table as the clinic project, taken from Melli Payamak's docs). */
const WS_ERRORS = {
  '-110': 'ملی‌پیامک به‌جای رمز، کلید API وب‌سرویس را می‌خواهد. کلید را در کادر رمز بگذارید',
  '-109': 'IP سرور باید در پنل ملی‌پیامک (بخش امنیت) مجاز شود',
  '-108': 'IP سرور به‌دلیل تلاش‌های ناموفق مسدود شده است',
  '-10': 'ارسال لینک در متغیرهای الگو ممنوع است',
  '-7': 'خطایی در شماره فرستنده رخ داده است',
  '-6': 'خطای داخلی ملی‌پیامک',
  '-5': 'متغیرها با الگوی ثبت‌شده همخوانی ندارند',
  '-4': 'کد الگو اشتباه است یا هنوز تأیید نشده',
  '-3': 'خط ارسالی در سیستم تعریف نشده است',
  '-2': 'هر بار فقط یک شماره مجاز است',
  '-1': 'دسترسی وب‌سرویس غیرفعال است. با پشتیبانی ملی‌پیامک تماس بگیرید',
  0: 'نام کاربری یا رمز اشتباه است',
  2: 'اعتبار کافی نیست',
  3: 'محدودیت در ارسال روزانه',
  4: 'محدودیت در حجم ارسال',
  5: 'شماره فرستنده معتبر نیست',
  6: 'سامانه ملی‌پیامک در حال به‌روزرسانی است',
  7: 'متن حاوی کلمه فیلترشده است',
  9: 'ارسال از خطوط عمومی با وب‌سرویس ممکن نیست',
  10: 'کاربر فعال نیست',
  11: 'ارسال نشد',
  12: 'مدارک کاربر کامل نیست',
  14: 'متن حاوی لینک است',
  18: 'شماره موبایل معتبر نیست',
  19: 'سقف ارسال روزانه وب‌سرویس پر شده است',
  35: 'شماره در لیست سیاه است',
};

/** Web service (username + password/key). A long numeric Value is the recId; a short one is an error code. */
async function webService(method, fields) {
  const res = await fetch(`https://rest.payamak-panel.com/api/SendSMS/${method}`, { method: 'POST', body: new URLSearchParams(fields) });
  const data = await res.json().catch(() => ({}));
  const value = String(data.Value ?? '').trim();
  const status = String(data.RetStatus ?? '').trim();
  if (res.ok && (/^\d{10,}$/.test(value) || (status === '1' && !(value in WS_ERRORS)))) return;
  console.error(`melipayamak ${method} failed:`, res.status, data);
  throw new Error(WS_ERRORS[value] || WS_ERRORS[status] || data.StrRetStatus || `خطای ${res.status}`);
}

/** Resolves when the provider accepted the message, throws with the provider's reason otherwise. */
async function sendMelipayamak(mobile, text, tpl) {
  const c = smsConfig();
  const bodyId = tpl?.template ? templateId(tpl.template) : null;
  const args = (tpl?.args || []).map(cleanArg);
  // 1) Web service, the way the owner's other projects (Zistino, clinic, CRM) connect. Chosen whenever a username is
  //    set; Melli Payamak accepts either the panel password or the web-service API key in the password field.
  if (c.username) {
    const auth = { username: c.username, password: c.password || c.apiKey };
    if (!auth.password) throw new Error('رمز یا کلید وب‌سرویس وارد نشده است');
    if (bodyId) return webService('BaseServiceNumber', { ...auth, text: args.join(';'), to: mobile, bodyId });
    return webService('SendSMS', { ...auth, from: c.sender, to: mobile, text, isflash: 'false' });
  }
  // 2) Console API: its token is a different one from the web-service key.
  const consoleSend = async (kind, body) => {
    const res = await fetch(`https://console.melipayamak.com/api/send/${kind}/${encodeURIComponent(c.apiKey)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    return consoleResult(res, await res.json().catch(() => ({})), `${kind} send`);
  };
  if (bodyId) return consoleSend('shared', { bodyId: Number(bodyId), to: mobile, args });
  return consoleSend('simple', { from: c.sender || undefined, to: mobile, text });
}

/** Never throws; `onError` receives the provider's reason (used by the admin test button). */
export async function sendSms(mobile, text, tpl = null, onError = null) {
  if (!mobile || !smsEnabled()) {
    if (!config.isProd && mobile) console.log(`[sms:disabled] to=${mobile}: ${text}${tpl ? ` (template ${tpl.template}: ${JSON.stringify(tpl.args)})` : ''}`);
    return false;
  }
  try {
    if (smsConfig().provider === 'melipayamak') await sendMelipayamak(mobile, text, tpl);
    else await sendKavenegar(mobile, text);
    return true;
  } catch (e) {
    onError?.(e.cause?.code ? `اتصال به سرور پیامک برقرار نشد (${e.cause.code})` : e.message);
    console.error('sms send failed:', e.message);
    return false;
  }
}

export function createNotification({ userId, type, title, body = null, ticketId = null }) {
  const info = db
    .prepare('INSERT INTO notifications (user_id, type, title, body, ticket_id) VALUES (?, ?, ?, ?, ?)')
    .run(userId, type, title, body, ticketId);
  const row = db.prepare('SELECT * FROM notifications WHERE id = ?').get(info.lastInsertRowid);
  emitToUser(userId, 'notification:new', row);
  return row;
}

/**
 * Notify a user through all enabled channels.
 * opts: { type, title, body, ticket, email: {subject, intro, body, cta}, sms: string | { text, template, args } }
 */
export async function notifyUser(user, opts) {
  if (!user || !user.is_active) return;
  createNotification({ userId: user.id, type: opts.type, title: opts.title, body: opts.body || null, ticketId: opts.ticket?.id || null });
  const ticketUrl = opts.ticket ? `${config.appUrl}/tickets/${opts.ticket.id}` : config.appUrl;
  if (user.notify_email && user.email && opts.email) {
    const html = emailLayout({
      title: opts.email.subject || opts.title,
      intro: opts.email.intro,
      body: opts.email.body,
      cta: opts.email.cta || 'مشاهده تیکت',
      ctaUrl: ticketUrl,
      footer: opts.email.footer,
    });
    sendEmail(user.email, opts.email.subject || opts.title, html, `${opts.title}\n${opts.email.body || ''}\n${ticketUrl}`);
  }
  if (user.notify_sms && user.mobile && opts.sms) {
    if (typeof opts.sms === 'string') sendSms(user.mobile, opts.sms);
    else sendSms(user.mobile, opts.sms.text, { template: opts.sms.template, args: opts.sms.args });
  }
}
