import { useEffect, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Settings, Save, Upload, Trash2, Palette, FileUp, Mail, ShieldCheck, Ticket, MessageSquare, Send, Sparkles } from 'lucide-react';
import toast from 'react-hot-toast';
import { api } from '@/lib/api';
import { useConfig } from '@/store/config';
import { Field, PageLoader, Spinner, Toggle } from '@/components/ui';
import { Logo } from '@/components/Logo';

/* Defined at module level: declaring it inside the component re-created the
   element type on every keystroke, which remounted the inputs and lost focus. */
function Section({ icon, title, children }: { icon: React.ReactNode; title: string; children: React.ReactNode }) {
  return (
    <section className="card p-5">
      <h2 className="mb-4 flex items-center gap-2 font-bold [&>svg]:h-4 [&>svg]:w-4 [&>svg]:text-brand">{icon} {title}</h2>
      <div className="space-y-4">{children}</div>
    </section>
  );
}

export default function AdminSettings() {
  const { reload } = useConfig();
  const { data, isLoading } = useQuery({ queryKey: ['admin-settings'], queryFn: () => api.get('/admin/settings') });
  const [s, setS] = useState<any>(null);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [testMobile, setTestMobile] = useState('');
  const [testing, setTesting] = useState(false);
  const [aiTesting, setAiTesting] = useState(false);
  const [aiTestResult, setAiTestResult] = useState('');
  const logoRef = useRef<HTMLInputElement>(null);
  useEffect(() => data && setS(data.settings), [data]);
  if (isLoading || !s) return <PageLoader />;

  const set = (k: string, v: any) => setS((p: any) => ({ ...p, [k]: v }));
  const save = async () => {
    setSaving(true);
    try {
      const { logo, ticket_counter, ...payload } = s;
      await api.put('/admin/settings', payload);
      await reload();
      toast.success('تنظیمات ذخیره شد');
    } catch (e: any) {
      toast.error(e.message);
    } finally {
      setSaving(false);
    }
  };
  const uploadLogo = async (f: File) => {
    setUploading(true);
    try {
      const form = new FormData();
      form.append('logo', f);
      const r = await api.upload('/admin/settings/logo', form);
      set('logo', r.logo);
      await reload();
      toast.success('لوگو به‌روز شد');
    } catch (e: any) {
      toast.error(e.message);
    } finally {
      setUploading(false);
    }
  };

  return (
    <div className="mx-auto max-w-4xl space-y-5">
      <div className="flex items-center gap-3">
        <div><h1 className="flex items-center gap-2 text-xl font-extrabold"><Settings className="h-5 w-5 text-brand" /> تنظیمات سامانه</h1><p className="text-xs text-slate-500">برندینگ، محدودیت آپلود، SLA و رفتار تیکت‌ها</p></div>
        <button className="btn-primary mr-auto" onClick={save} disabled={saving}>{saving ? <Spinner className="h-4 w-4" /> : <Save className="h-4 w-4" />} ذخیره تغییرات</button>
      </div>

      <Section icon={<Palette />} title="برندینگ">
        <div className="flex flex-wrap items-center gap-4">
          <div className="flex h-20 min-w-[200px] items-center justify-center rounded-xl border border-dashed border-slate-300 bg-slate-50 px-4 dark:border-slate-700 dark:bg-slate-800"><Logo /></div>
          <div className="flex flex-col gap-2">
            <input ref={logoRef} type="file" accept="image/png,image/jpeg,image/svg+xml,image/webp" hidden onChange={(e) => e.target.files?.[0] && uploadLogo(e.target.files[0])} />
            <button className="btn-secondary btn-sm" onClick={() => logoRef.current?.click()} disabled={uploading}>{uploading ? <Spinner className="h-4 w-4" /> : <Upload className="h-4 w-4" />} بارگذاری لوگو</button>
            {s.logo && <button className="btn-ghost btn-sm text-rose-600" onClick={async () => { await api.del('/admin/settings/logo'); set('logo', ''); reload(); }}><Trash2 className="h-4 w-4" /> حذف لوگو</button>}
            <span className="text-[11px] text-slate-400">PNG / SVG / JPG — حداکثر ۵ مگابایت، ترجیحاً پس‌زمینه شفاف</span>
          </div>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="نام شرکت (فارسی)"><input className="input" value={s.company_name} onChange={(e) => set('company_name', e.target.value)} /></Field>
          <Field label="نام شرکت (انگلیسی)"><input className="input ltr" value={s.company_name_en || ''} onChange={(e) => set('company_name_en', e.target.value)} dir="ltr" /></Field>
          <Field label="عنوان سایت"><input className="input" value={s.site_title} onChange={(e) => set('site_title', e.target.value)} /></Field>
          <Field label="توضیح کوتاه (زیر عنوان)"><input className="input" value={s.tagline || ''} onChange={(e) => set('tagline', e.target.value)} /></Field>
          <Field label="شعار"><input className="input" value={s.slogan || ''} onChange={(e) => set('slogan', e.target.value)} /></Field>
          <Field label="آدرس"><input className="input" value={s.address || ''} onChange={(e) => set('address', e.target.value)} /></Field>
          <Field label="رنگ برند"><div className="flex items-center gap-2"><input type="color" value={s.brand_color} onChange={(e) => set('brand_color', e.target.value)} className="h-10 w-14 cursor-pointer rounded-lg border border-slate-200" /><input className="input ltr flex-1" value={s.brand_color} onChange={(e) => set('brand_color', e.target.value)} dir="ltr" /></div></Field>
          <Field label="وب‌سایت"><input className="input ltr" value={s.website || ''} onChange={(e) => set('website', e.target.value)} dir="ltr" /></Field>
          <Field label="ایمیل پشتیبانی"><input className="input ltr" value={s.support_email || ''} onChange={(e) => set('support_email', e.target.value)} dir="ltr" /></Field>
          <Field label="تلفن پشتیبانی"><input className="input ltr" value={s.support_phone || ''} onChange={(e) => set('support_phone', e.target.value)} dir="ltr" /></Field>
        </div>
        <Field label="ساعات پاسخ‌گویی"><input className="input" value={s.working_hours || ''} onChange={(e) => set('working_hours', e.target.value)} /></Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="لینک صفحه وضعیت سرویس‌ها (Status)" hint="مثلاً https://status.softmiliac.com — در منو و داشبورد نمایش داده می‌شود."><input className="input ltr" value={s.status_url || ''} onChange={(e) => set('status_url', e.target.value)} dir="ltr" placeholder="https://" /></Field>
          <Field label="عنوان لینک وضعیت"><input className="input" value={s.status_label || ''} onChange={(e) => set('status_label', e.target.value)} placeholder="وضعیت سرویس‌ها و اختلالات" /></Field>
        </div>
        <Field label="پیام خوش‌آمد (بالای فرم ثبت تیکت)"><textarea className="input min-h-[80px]" value={s.welcome_message || ''} onChange={(e) => set('welcome_message', e.target.value)} /></Field>
      </Section>

      <Section icon={<Ticket />} title="تیکت‌ها و محصولات">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="بستن خودکار پس از حل (روز)" hint="۰ = غیرفعال"><input className="input ltr" type="number" min={0} value={s.auto_close_resolved_days} onChange={(e) => set('auto_close_resolved_days', Number(e.target.value))} /></Field>
          <Field label="مهلت بازگشایی تیکت بسته (روز)"><input className="input ltr" type="number" min={1} value={s.reopen_window_days} onChange={(e) => set('reopen_window_days', Number(e.target.value))} /></Field>
        </div>
        <p className="rounded-xl bg-slate-50 p-3 text-xs text-slate-500 dark:bg-slate-800">محصولات، ساعت کاری و پیشوند شماره تیکت برای هر شرکت جداگانه در صفحه «شرکت‌ها و برندها» تنظیم می‌شود.</p>
        <Field label="ضریب SLA بر اساس اولویت" hint="مهلت بخش × ضریب. مثلاً فوری ۰٫۲۵ یعنی یک‌چهارم زمان عادی.">
          <div className="grid grid-cols-4 gap-2">
            {(['urgent', 'high', 'normal', 'low'] as const).map((k) => (
              <div key={k}><span className="mb-1 block text-[11px] text-slate-500">{{ urgent: 'فوری', high: 'زیاد', normal: 'عادی', low: 'کم' }[k]}</span><input className="input ltr" type="number" step="0.05" min="0.05" value={s.sla_priority_multiplier?.[k] ?? 1} onChange={(e) => set('sla_priority_multiplier', { ...s.sla_priority_multiplier, [k]: Number(e.target.value) })} /></div>
            ))}
          </div>
        </Field>
        <Toggle checked={!!s.notify_new_ticket_all_dept_agents} onChange={(v) => set('notify_new_ticket_all_dept_agents', v)} label="اطلاع‌رسانی تیکت جدید به همه کارشناسان بخش" description="در غیر این صورت فقط کارشناس تخصیص‌یافته مطلع می‌شود." />
        <Toggle checked={!!s.agents_see_all_departments} onChange={(v) => set('agents_see_all_departments', v)} label="کارشناسان همه بخش‌ها را ببینند" description="در حالت پیش‌فرض هر کارشناس فقط تیکت‌های بخش‌های خودش را می‌بیند." />
      </Section>

      <Section icon={<FileUp />} title="پیوست‌ها">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="حداکثر حجم هر فایل (مگابایت)"><input className="input ltr" type="number" min={1} max={2048} value={s.max_upload_mb} onChange={(e) => set('max_upload_mb', Number(e.target.value))} /></Field>
          <Field label="حداکثر تعداد فایل در هر پیام"><input className="input ltr" type="number" min={1} max={30} value={s.max_attachments} onChange={(e) => set('max_attachments', Number(e.target.value))} /></Field>
        </div>
        <Field label="پسوندهای مجاز" hint="با کاما جدا کنید. پیام صوتی همیشه مجاز است."><textarea className="input ltr min-h-[70px] text-xs" value={s.allowed_extensions} onChange={(e) => set('allowed_extensions', e.target.value)} dir="ltr" /></Field>
        <p className="text-xs text-slate-400">توجه: حداکثر حجم آپلود در Nginx (client_max_body_size) نیز باید متناسب تنظیم شود.</p>
      </Section>

      <Section icon={<ShieldCheck />} title="دسترسی">
        <Toggle checked={!!s.allow_registration} onChange={(v) => set('allow_registration', v)} label="ثبت‌نام آزاد مشتریان" description="در صورت غیرفعال بودن، فقط مدیر می‌تواند کاربر بسازد." />
        <Toggle checked={s.otp_login_enabled !== false} onChange={(v) => set('otp_login_enabled', v)} label="ورود با کد یک‌بارمصرف (OTP)" description="ارسال کد ۶ رقمی به موبایل (پیامک) یا ایمیل. برای پیامک، بخش «پیامک» همین صفحه را تنظیم کنید." />
        <Toggle checked={s.password_login_enabled !== false} onChange={(v) => set('password_login_enabled', v)} label="ورود با رمز عبور" description="اگر خاموش شود، فقط ورود با کد یک‌بارمصرف فعال است." />
      </Section>

      <Section icon={<Sparkles />} title="دستیار هوشمند (چت‌بات قبل از ثبت تیکت)">
        <Toggle checked={!!s.ai_chat_enabled} onChange={(v) => set('ai_chat_enabled', v)} label="فعال باشد" description="مشتری اول در سوالات متداول و فایل‌های راهنمای دستیار جستجو می‌کند، بعد با دستیار گفتگو می‌کند و اگر حل نشد تیکت می‌زند. متن گفتگو به‌عنوان یادداشت داخلی به تیکت پیوست می‌شود." />
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="نحوه اتصال">
            <select className="input" value={s.ai_chat_mode || 'api'} onChange={(e) => set('ai_chat_mode', e.target.value)}>
              <option value="api">API — سرور تیکت به API دستیار وصل می‌شود (توصیه‌شده)</option>
              <option value="embed">Embed — صفحه دستیار داخل مرحله چت نمایش داده می‌شود</option>
            </select>
          </Field>
          <Field label="نام دستیار"><input className="input" value={s.ai_chat_name || ''} onChange={(e) => set('ai_chat_name', e.target.value)} placeholder="میلی" /></Field>
          {s.ai_chat_mode === 'embed' ? (
            <Field label="آدرس صفحه دستیار" hint="مثلاً https://aiassist.softmiliac.com — آن سایت باید اجازه نمایش در iframe از support.softmiliac.com را بدهد."><input className="input ltr" value={s.ai_chat_url || ''} onChange={(e) => set('ai_chat_url', e.target.value)} dir="ltr" /></Field>
          ) : (
            <>
              <Field label="آدرس API دستیار" hint="POST با بدنه JSON شامل messages[{role,content}]؛ پاسخ JSON با کلید reply (یا answer/choices[0].message.content)."><input className="input ltr" value={s.ai_chat_api_url || ''} onChange={(e) => set('ai_chat_api_url', e.target.value)} dir="ltr" placeholder="https://aiassist.softmiliac.com/api/chat" /></Field>
              <Field label="کلید API" hint="یکی از کلیدهای INTEGRATION_API_KEYS که در فایل .env سرور دستیار تعریف شده است."><input className="input ltr" type="password" autoComplete="new-password" value={s.ai_chat_api_key || ''} onChange={(e) => set('ai_chat_api_key', e.target.value)} dir="ltr" /></Field>
              <Field label="حداکثر پرسش در هر گفتگو"><input className="input ltr" type="number" min={1} max={50} value={s.ai_chat_max_turns ?? 8} onChange={(e) => set('ai_chat_max_turns', Number(e.target.value))} /></Field>
            </>
          )}
        </div>
        <Field label="متن خوش‌آمد دستیار"><textarea className="input min-h-[70px]" value={s.ai_chat_intro || ''} onChange={(e) => set('ai_chat_intro', e.target.value)} /></Field>
        {s.ai_chat_mode !== 'embed' && (
          <div className="flex flex-wrap items-center gap-2 rounded-xl border border-dashed border-slate-300 p-3 dark:border-slate-700">
            <button className="btn-secondary" disabled={aiTesting} onClick={async () => { setAiTesting(true); setAiTestResult(''); try { const r = await api.post('/ai/test', {}); setAiTestResult(`✅ پاسخ در ${r.ms} میلی‌ثانیه: «${r.reply}»`); } catch (e: any) { setAiTestResult('❌ ' + e.message); } finally { setAiTesting(false); } }}>{aiTesting ? <Spinner className="h-4 w-4" /> : <Sparkles className="h-4 w-4" />} تست اتصال (ابتدا ذخیره کنید)</button>
            {aiTestResult && <span className="text-xs">{aiTestResult}</span>}
          </div>
        )}
      </Section>

      <Section icon={<Mail />} title="کانال‌های اطلاع‌رسانی">
        <div className={`rounded-xl border p-3 text-sm ${data.channels.email ? 'border-emerald-200 bg-emerald-50 dark:bg-emerald-500/10' : 'border-slate-200 bg-slate-50 dark:border-slate-700 dark:bg-slate-800'}`}><div className="font-semibold">ایمیل (SMTP)</div><div className="text-xs text-slate-500">{data.channels.email ? 'فعال' : 'غیرفعال — متغیرهای SMTP_* را در فایل .env تنظیم کنید.'}</div></div>
      </Section>

      <Section icon={<MessageSquare />} title="پیامک (ملی‌پیامک / کاوه‌نگار)">
        <div className={`rounded-xl border p-3 text-sm ${data.channels.sms ? 'border-emerald-200 bg-emerald-50 dark:bg-emerald-500/10' : 'border-amber-200 bg-amber-50 dark:border-amber-500/30 dark:bg-amber-500/10'}`}>
          <div className="font-semibold">{data.channels.sms ? `پیامک فعال است (${data.channels.sms_provider === 'melipayamak' ? 'ملی‌پیامک' : 'کاوه‌نگار'})` : 'پیامک غیرفعال است'}</div>
          <div className="text-xs text-slate-500">همه‌چیز را همین‌جا تنظیم و ذخیره کنید؛ نیازی به ویرایش فایل .env نیست. (اگر در .env هم مقداری باشد، مقدار پنل اولویت دارد.)</div>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="ارائه‌دهنده پیامک">
            <select className="input" value={s.sms_provider || ''} onChange={(e) => set('sms_provider', e.target.value)}>
              <option value="">غیرفعال</option>
              <option value="melipayamak">ملی‌پیامک (melipayamak.com)</option>
              <option value="kavenegar">کاوه‌نگار (kavenegar.com)</option>
            </select>
          </Field>
          {s.sms_provider === 'melipayamak' && (
            <>
              <Field label="نام کاربری ملی‌پیامک" hint="همان نام کاربری ورود به پنل ملی‌پیامک؛ مثل زیستینو، ذهن سبز و CRM."><input className="input ltr" name="sms-username" autoComplete="off" value={s.sms_username || ''} onChange={(e) => set('sms_username', e.target.value)} dir="ltr" placeholder={data.channels.sms_env?.username || ''} /></Field>
              <Field label="رمز یا کلید وب‌سرویس" hint="رمز ورود به پنل ملی‌پیامک یا کلید API وب‌سرویس آن."><input className="input ltr" type="password" autoComplete="new-password" value={s.sms_password || ''} onChange={(e) => set('sms_password', e.target.value)} dir="ltr" /></Field>
            </>
          )}
          <Field label={s.sms_provider === 'melipayamak' ? 'کلید کنسول (اختیاری)' : 'کلید API'} hint={s.sms_provider === 'melipayamak' ? 'فقط اگر نام کاربری را خالی می‌گذارید: توکن console.melipayamak.com' : 'از پنل ارائه‌دهنده'}>
            <input className="input ltr" type="password" autoComplete="new-password" value={s.sms_api_key || ''} onChange={(e) => set('sms_api_key', e.target.value)} dir="ltr" placeholder={data.channels.sms_env?.api_key ? '(از فایل .env خوانده می‌شود)' : ''} />
          </Field>
          <Field label="شماره خط ارسال" hint="فقط برای ارسال متن آزاد لازم است؛ ارسال با الگو به خط اختصاصی نیاز ندارد."><input className="input ltr" value={s.sms_sender || ''} onChange={(e) => set('sms_sender', e.target.value)} dir="ltr" placeholder="مثلاً 3000xxxx" /></Field>
        </div>

        {s.sms_provider === 'melipayamak' && data.channels.sms_templates && (
          <div>
            <div className="mb-1 text-sm font-semibold">الگوهای پیامک</div>
            <p className="mb-3 text-xs leading-6 text-slate-500">هر متن را عیناً در پنل ملی‌پیامک → «خدمات» → «ارسال با الگو» ثبت کنید. بعد از تأیید، «کد الگو» (bodyId) هر ردیف را در کادر همان ردیف وارد و ذخیره کنید. تا وقتی کد الگو خالی باشد، همان متن به‌صورت آزاد از «شماره خط ارسال» فرستاده می‌شود.</p>
            <div className="divide-y divide-slate-100 overflow-hidden rounded-xl border border-slate-200 dark:divide-slate-800 dark:border-slate-700">
              {Object.entries(data.channels.sms_templates as Record<string, { configured: boolean; text: string; env: string; args: string[] }>).map(([k, t]) => (
                <div key={k} className="grid gap-2 px-3 py-3 sm:grid-cols-[1fr_170px] sm:items-center">
                  <div>
                    <div className="mb-1 text-[11px] font-bold text-slate-500">{{ otp: 'کد ورود یک‌بارمصرف', ticket_created: 'ثبت تیکت', ticket_reply: 'پاسخ کارشناس', ticket_resolved: 'حل تیکت', ticket_assigned: 'تخصیص به کارشناس' }[k as string] || k} <span className="font-normal text-slate-400">— متغیر {'{0}'}: {t.args.join('، ')}</span></div>
                    <pre className="select-all whitespace-pre-wrap rounded-lg bg-slate-50 px-3 py-2 font-sans text-[13px] leading-6 dark:bg-slate-800" dir="rtl">{t.text}</pre>
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] text-slate-500">کد الگو (bodyId)</label>
                    <input className="input ltr py-1.5 text-xs" value={s.sms_templates?.[k] || ''} onChange={(e) => set('sms_templates', { ...(s.sms_templates || {}), [k]: e.target.value.replace(/\D/g, '') })} dir="ltr" placeholder={data.channels.sms_env?.templates?.[k] ? 'از .env' : 'مثلاً 123456'} />
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        <div className="flex flex-wrap items-end gap-2 rounded-xl border border-dashed border-slate-300 p-3 dark:border-slate-700">
          <Field label="ارسال پیامک آزمایشی" hint="ابتدا تنظیمات را ذخیره کنید؛ بعد یک پیامک تست (الگوی کد ورود) به این شماره ارسال می‌شود.">
            <input className="input ltr w-48" value={testMobile} onChange={(e) => setTestMobile(e.target.value)} dir="ltr" placeholder="09xxxxxxxxx" />
          </Field>
          <button className="btn-secondary" disabled={testing || !testMobile} onClick={async () => { setTesting(true); try { const r = await api.post('/admin/settings/sms-test', { mobile: testMobile }); toast.success(r.used_template ? 'پیامک با الگو ارسال شد' : 'پیامک (متن آزاد) ارسال شد'); } catch (e: any) { toast.error(e.message); } finally { setTesting(false); } }}>{testing ? <Spinner className="h-4 w-4" /> : <Send className="h-4 w-4" />} ارسال تست</button>
        </div>
      </Section>

      <div className="flex justify-end"><button className="btn-primary" onClick={save} disabled={saving}>{saving ? <Spinner className="h-4 w-4" /> : <Save className="h-4 w-4" />} ذخیره تغییرات</button></div>
    </div>
  );
}
