import { useEffect, useRef, useState } from 'react';
import clsx from 'clsx';
import { Sparkles, Send, MessageSquarePlus, Bot, User as UserIcon, RotateCcw, ExternalLink } from 'lucide-react';
import { api } from '@/lib/api';
import { useConfig } from '@/store/config';
import { useAuth } from '@/store/auth';
import { Spinner } from '@/components/ui';
import { faNum, linkify, renderMarkdown } from '@/lib/format';
import type { KbArticle } from '@/lib/types';

export type ChatMsg = { role: 'user' | 'assistant'; content: string };

/** Appends a question; retrying one that never got an answer does not repeat it. */
export function withQuestion(messages: ChatMsg[], content: string): ChatMsg[] {
  const last = messages[messages.length - 1];
  return last?.role === 'user' && last.content === content ? messages : [...messages, { role: 'user', content }];
}

/** False once unmounted, so a slow assistant reply cannot overwrite a conversation that moved on. */
export function useAlive() {
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => { alive.current = false; };
  }, []);
  return alive;
}

interface Props {
  companyId: number;
  deptId: number;
  companyName?: string;
  deptName?: string;
  suggestions?: KbArticle[];
  /** Owned by the wizard: starts with what was asked in the guide step and ends up on the ticket. */
  messages: ChatMsg[];
  onMessages: (m: ChatMsg[]) => void;
  onContinue: () => void;
  onBack: () => void;
}

/**
 * Step «دستیار هوشمند»: the customer chats with the AI assistant (proxied by the
 * ticket server, or the aiassist site embedded) before opening a ticket.
 */
export function AiChatStep({ companyId, deptId, companyName, deptName, suggestions = [], messages, onMessages: setMessages, onContinue, onBack }: Props) {
  const { settings } = useConfig();
  const { user } = useAuth();
  const ai = settings.ai_chat!;
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const alive = useAlive();
  const listRef = useRef<HTMLDivElement>(null);
  const taRef = useRef<HTMLTextAreaElement>(null);
  const userTurns = messages.filter((m) => m.role === 'user').length;
  const limit = !busy && userTurns >= ai.max_turns;

  useEffect(() => {
    listRef.current?.scrollTo({ top: listRef.current.scrollHeight, behavior: 'smooth' });
  }, [messages, busy]);

  const send = async (text?: string) => {
    const content = (text ?? input).trim();
    if (!content || busy) return;
    setInput('');
    setError('');
    const next = withQuestion(messages, content);
    setMessages(next);
    setBusy(true);
    try {
      const r = await api.post<{ reply: string; turns_left: number }>('/ai/chat', { messages: next, company_id: companyId || undefined, department_id: deptId || undefined });
      if (alive.current) setMessages([...next, { role: 'assistant', content: r.reply }]);
    } catch (e: any) {
      if (alive.current) setError(e.message || 'خطا در ارتباط با دستیار');
    } finally {
      if (alive.current) {
        setBusy(false);
        setTimeout(() => taRef.current?.focus(), 50);
      }
    }
  };

  if (ai.mode === 'embed') {
    const src = `${ai.url}${ai.url.includes('?') ? '&' : '?'}embed=1&company=${encodeURIComponent(companyName || '')}&department=${encodeURIComponent(deptName || '')}`;
    return (
      <div className="card overflow-hidden animate-fade-in">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-4 py-3 dark:border-slate-800">
          <div className="flex items-center gap-2">
            <span className="flex h-9 w-9 items-center justify-center rounded-full bg-brand/10 text-brand"><Sparkles className="h-4 w-4" /></span>
            <div>
              <div className="text-sm font-bold">گفتگو با {ai.name}</div>
              <div className="text-[11px] text-slate-500">قبل از ثبت تیکت، از دستیار هوشمند بپرسید.</div>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <a href={ai.url} target="_blank" rel="noopener noreferrer" className="btn-ghost btn-sm"><ExternalLink className="h-3.5 w-3.5" /> باز کردن در صفحه جدید</a>
            <button type="button" className="btn-secondary btn-sm" onClick={onBack}>{deptName} <span className="text-brand">· تغییر</span></button>
          </div>
        </div>
        <iframe src={src} title={ai.name} className="h-[560px] w-full bg-transparent" allow="clipboard-write; microphone" />
        <div className="flex flex-col items-center gap-2 border-t border-dashed border-brand/40 bg-brand/[0.04] p-4 text-center">
          <span className="text-sm font-bold">پاسخ خود را پیدا نکردید؟</span>
          <button type="button" className="btn-primary px-6" onClick={onContinue}><MessageSquarePlus className="h-4 w-4" /> پاسخم را نگرفتم، تیکت ثبت می‌کنم</button>
        </div>
      </div>
    );
  }

  return (
    <div className="card flex flex-col overflow-hidden animate-fade-in">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-4 py-3 dark:border-slate-800">
        <div className="flex items-center gap-2">
          <span className="relative flex h-10 w-10 items-center justify-center rounded-full border-2 border-brand/60 bg-brand/10 text-brand shadow-[0_0_18px_-4px_rgb(var(--brand-rgb))]"><Sparkles className="h-4.5 w-4.5" /></span>
          <div>
            <div className="text-sm font-bold">{ai.name} — دستیار هوشمند</div>
            <div className="text-[11px] text-slate-500">{companyName}{deptName ? ` › ${deptName}` : ''} · پاسخ‌ها بر پایه راهنماهای رسمی ساخته می‌شوند.</div>
          </div>
        </div>
        <div className="flex items-center gap-1.5">
          {messages.length > 0 && <button type="button" className="btn-ghost btn-sm" onClick={() => { setMessages([]); setError(''); }}><RotateCcw className="h-3.5 w-3.5" /> گفتگوی جدید</button>}
          <button type="button" className="btn-secondary btn-sm" onClick={onBack}>{deptName} <span className="text-brand">· تغییر</span></button>
        </div>
      </div>

      {/* Thread */}
      <div ref={listRef} className="max-h-[460px] min-h-[300px] flex-1 space-y-4 overflow-y-auto px-4 py-5 sm:px-6">
        {messages.length === 0 && (
          <div className="flex flex-col items-center py-4 text-center">
            <span className="mb-3 flex h-16 w-16 items-center justify-center rounded-full border-2 border-brand/60 text-brand shadow-[0_0_28px_-6px_rgb(var(--brand-rgb))]"><Bot className="h-8 w-8" /></span>
            <h3 className="text-lg font-extrabold text-brand">سلام! چطور می‌تونم کمکت کنم؟</h3>
            <p className="mt-2 max-w-md text-sm leading-7 text-slate-500">{ai.intro}</p>
            {suggestions.length > 0 && (
              <div className="mt-5 grid w-full max-w-lg gap-2 sm:grid-cols-2">
                {suggestions.slice(0, 4).map((a) => (
                  <button key={a.id} type="button" onClick={() => send(a.title)} className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-start text-[13px] font-medium transition hover:border-brand/50 hover:bg-brand/5 dark:border-slate-700 dark:bg-slate-800">
                    💡 {a.title}
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
        {messages.map((m, i) => (
          <div key={i} className={clsx('flex items-end gap-2', m.role === 'user' ? 'flex-row' : 'flex-row-reverse')} dir="rtl">
            <span className={clsx('mb-5 hidden h-8 w-8 shrink-0 items-center justify-center rounded-full sm:flex', m.role === 'user' ? 'bg-slate-200 text-slate-600 dark:bg-slate-700 dark:text-slate-200' : 'bg-brand/15 text-brand')}>{m.role === 'user' ? <UserIcon className="h-4 w-4" /> : <Sparkles className="h-4 w-4" />}</span>
            <div className={clsx('max-w-[85%] sm:max-w-[75%]')}>
              <div className={clsx('mb-1 text-[11px] text-slate-400', m.role === 'user' ? 'text-end' : 'text-start')}>{m.role === 'user' ? user?.name || 'شما' : ai.name}</div>
              <div className={clsx('rounded-2xl px-4 py-2.5 text-[14.5px] leading-7 shadow-sm', m.role === 'user' ? 'msg-mine rounded-br-md bg-brand text-white' : 'rounded-bl-md border border-slate-200 bg-white text-slate-800 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100')}>
                {m.role === 'user'
                  ? <div className="message-body whitespace-pre-wrap break-words" dir="auto" dangerouslySetInnerHTML={{ __html: linkify(m.content) }} />
                  : <div className="prose-fa break-words text-[14.5px]" dangerouslySetInnerHTML={{ __html: renderMarkdown(m.content) }} />}
              </div>
            </div>
          </div>
        ))}
        {busy && (
          <div className="flex items-center gap-2 text-xs text-slate-400" dir="rtl">
            <span className="flex gap-0.5"><span className="h-1.5 w-1.5 animate-bounce rounded-full bg-brand/70" /><span className="h-1.5 w-1.5 animate-bounce rounded-full bg-brand/70 [animation-delay:120ms]" /><span className="h-1.5 w-1.5 animate-bounce rounded-full bg-brand/70 [animation-delay:240ms]" /></span>
            {ai.name} در حال نوشتن…
          </div>
        )}
        {error && <div className="rounded-xl bg-rose-50 px-3 py-2 text-xs text-rose-700 dark:bg-rose-500/10 dark:text-rose-300">{error}</div>}
      </div>

      {/* Composer */}
      <div className="border-t border-slate-100 p-3 dark:border-slate-800">
        {limit ? (
          <div className="rounded-xl bg-amber-50 px-3 py-2 text-center text-xs text-amber-800 dark:bg-amber-500/10 dark:text-amber-200">به سقف پرسش‌های این گفتگو رسیدید. اگر پاسخ نگرفتید، تیکت ثبت کنید تا کارشناس پاسخ دهد.</div>
        ) : (
          <div className="flex items-end gap-2 rounded-2xl border border-slate-300 bg-white px-3 py-2 focus-within:border-brand focus-within:ring-4 focus-within:ring-brand/15 dark:border-slate-700 dark:bg-slate-900">
            <textarea
              ref={taRef}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); } }}
              rows={1}
              placeholder="سوالت رو اینجا بنویس…"
              className="max-h-32 min-h-[28px] flex-1 resize-none bg-transparent py-1 text-sm leading-7 outline-none placeholder:text-slate-400"
              dir="auto"
              disabled={busy}
              autoFocus
            />
            <button type="button" className="btn-primary h-9 w-9 !rounded-full !p-0" onClick={() => send()} disabled={busy || !input.trim()} aria-label="ارسال">
              {busy ? <Spinner className="h-4 w-4" /> : <Send className="h-4 w-4 -scale-x-100" />}
            </button>
          </div>
        )}
        <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
          <span className="text-[11px] text-slate-400">{userTurns > 0 ? `${faNum(userTurns)} پرسش از ${faNum(ai.max_turns)}` : 'Enter برای ارسال، Shift+Enter برای خط جدید'}</span>
          <button type="button" className={clsx(messages.length ? 'btn-primary' : 'btn-secondary', 'btn-sm')} onClick={onContinue}>
            <MessageSquarePlus className="h-4 w-4" /> {messages.length ? 'پاسخم را نگرفتم، تیکت ثبت می‌کنم' : 'رد کردن و ثبت تیکت'}
          </button>
        </div>
      </div>
    </div>
  );
}
