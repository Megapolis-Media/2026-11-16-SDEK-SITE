'use client';

import { type FormEvent, type RefObject, useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { supportDescriptionLimit } from '../support-types';
import type { SupportVisitor, SupportRecoveryCode, CentralTicket, CentralMessage, CentralMessages } from '../support-bridge-types';
import { Icon } from './icons';
import './support.css';

const subjects = ['Технический вопрос', 'Общий вопрос'];
const statusLabels: Record<string, string> = { NEW: 'Ожидает ответа', IN_PROGRESS: 'В работе', CLOSED: 'Завершено' };
const expiryDate = new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const ticketDate = new Intl.DateTimeFormat('ru-RU', { dateStyle: 'short', timeStyle: 'short' });

export function SupportButton({ onClick, compact = false }: { onClick: () => void; compact?: boolean }) {
  return <button type="button" className={compact ? 'air-support' : 'site-support-link'}
    aria-label="Техническая поддержка" aria-haspopup="dialog" aria-controls="technical-support" onClick={onClick}>
    <Icon name="support" size={18} /><span>{compact ? 'Поддержка' : 'Техническая поддержка'}</span>
  </button>;
}

export function SupportDialog({ dialogRef }: { dialogRef: RefObject<HTMLDialogElement | null> }) {
  const open = useSyncExternalStore(useCallback(listener => {
    const dialog = dialogRef.current;
    if (!dialog) return () => {};
    const observer = new MutationObserver(listener);
    observer.observe(dialog, { attributes: true, attributeFilter: ['open'] });
    return () => observer.disconnect();
  }, [dialogRef]), useCallback(() => !!dialogRef.current?.open, [dialogRef]), () => false);
  const submission = useRef<{ key: string; id: string } | null>(null);
  const sending = useRef<{ key: string; id: string } | null>(null);
  const mutation = useRef<AbortController | null>(null);
  const chosen = useRef<number | null>(null);
  const [visitor, setVisitor] = useState<SupportVisitor | null>();
  const [tickets, setTickets] = useState<CentralTicket[]>([]);
  const [older, setOlder] = useState<number | null>(null);
  const [ticket, setTicket] = useState<CentralTicket | null>(null);
  const [messages, setMessages] = useState<CentralMessage[]>([]);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [subject, setSubject] = useState('');
  const [recovering, setRecovering] = useState(false);
  const [enteredCode, setEnteredCode] = useState('');
  const [recovery, setRecovery] = useState<SupportRecoveryCode | null>(null);
  const [copyNotice, setCopyNotice] = useState('');
  const savedCode = useRef<HTMLInputElement>(null);
  const [description, setDescription] = useState('');
  const [message, setMessage] = useState('');
  const [reload, setReload] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const messageList = useRef<HTMLOListElement>(null);
  const followMessages = useRef(true);

  useEffect(() => {
    if (!open) return;
    const abort = new AbortController();
    async function restore() {
      try {
        const session = await bridge<{ visitor: SupportVisitor }>('session', undefined, abort.signal);
        const page = await bridge<TicketPage>('tickets', undefined, abort.signal);
        if (abort.signal.aborted) return;
        setVisitor(session.visitor); setName(session.visitor.name); setEmail(session.visitor.email ?? '');
        setRecovering(false);
        setTickets(page.tickets); setOlder(page.hasMore ? page.nextCursor : null);
        setTicket(page.tickets.find(item => item.id === chosen.current) ?? page.tickets[0] ?? null);
        setMessages([]); setError('');
      } catch (reason) {
        if (abort.signal.aborted) return;
        if (reason instanceof SupportError && reason.code === 'SESSION_INVALID') {
          setVisitor(null); setTicket(null); setTickets([]); setMessages([]); setError('');
        } else setError(reason instanceof Error ? reason.message : 'Не удалось открыть поддержку.');
      }
    }
    void restore();
    return () => { abort.abort(); mutation.current?.abort(); };
  }, [open, reload]);

  const ticketId = ticket?.id;
  useEffect(() => { followMessages.current = true; }, [open, ticketId]);
  useEffect(() => {
    const list = messageList.current;
    if (open && list && followMessages.current) list.scrollTop = list.scrollHeight;
  }, [messages, open]);
  useEffect(() => {
    if (!open || !ticketId) return;
    const abort = new AbortController();
    let cursor = 0;
    let failures = 0;
    let pending = false;
    let timer: ReturnType<typeof setTimeout>;
    async function update() {
      clearTimeout(timer);
      if (pending || abort.signal.aborted) return;
      if (document.hidden) { timer = setTimeout(update, 30_000); return; }
      pending = true;
      let delay = 5000;
      try {
        let page: CentralMessages;
        do {
          page = await bridge<CentralMessages>(`tickets/${ticketId}/messages?after=${cursor}`, undefined, abort.signal);
          if (abort.signal.aborted) return;
          if (page.hasMore && page.nextCursor <= cursor) throw new Error('Не удалось загрузить следующую страницу переписки.');
          cursor = page.nextCursor;
          setMessages(previous => mergeMessages(previous, page.messages));
          setTicket(previous => previous?.id === ticketId ? page.ticket : previous);
        } while (page.hasMore);
        failures = 0;
        setError('');
      } catch (reason) {
        if (abort.signal.aborted) return;
        delay = reason instanceof SupportError && reason.status === 429 ? 60_000 : Math.min(60_000, 5000 * 2 ** ++failures);
        setError(reason instanceof Error ? reason.message : 'Связь с поддержкой прервалась.');
      } finally {
        pending = false;
        if (!abort.signal.aborted) timer = setTimeout(update, delay);
      }
    }
    void update();
    document.addEventListener('visibilitychange', update);
    return () => { abort.abort(); clearTimeout(timer); document.removeEventListener('visibilitychange', update); };
  }, [open, ticketId]);

  async function perform(action: (signal: AbortSignal) => Promise<void>) {
    if (busy) return;
    const abort = new AbortController();
    mutation.current = abort;
    setBusy(true); setError('');
    try { await action(abort.signal); }
    catch (reason) { if (!abort.signal.aborted) setError(reason instanceof Error ? reason.message : 'Не удалось выполнить запрос.'); }
    finally { if (mutation.current === abort) { mutation.current = null; setBusy(false); } }
  }

  async function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!description.trim() || !name.trim() || !email.trim() || !subjects.includes(subject)) return;
    await perform(async signal => {
      const session = await bridge<{ visitor: SupportVisitor }>('session', { name: name.trim(), email: email.trim() }, signal);
      const body = description.trim();
      const signature = JSON.stringify([name.trim(), email.trim(), subject, body]);
      if (submission.current?.key !== signature) submission.current = { key: signature, id: crypto.randomUUID() };
      const result = await bridge<{ ticket: CentralTicket; messages: CentralMessage[] }>('tickets',
        { subject, body, clientRequestId: submission.current.id, contactEmail: email.trim() }, signal);
      if (signal.aborted) return;
      setVisitor(session.visitor);
      setTickets(previous => [result.ticket, ...previous.filter(item => item.id !== result.ticket.id)]);
      chosen.current = result.ticket.id; setTicket(result.ticket); setMessages(result.messages);
      submission.current = null;
      setDescription('');
      if (!tickets.length) {
        const code = await bridge<SupportRecoveryCode>('session/recovery-code', {}, signal);
        if (!signal.aborted) { setRecovery(code); setCopyNotice(''); }
      }
    });
  }

  function recover(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void perform(async signal => {
      const session = await bridge<{ visitor: SupportVisitor }>('session/recover', { recoveryCode: enteredCode }, signal);
      const page = await bridge<TicketPage>('tickets', undefined, signal);
      if (signal.aborted) return;
      setVisitor(session.visitor); setName(session.visitor.name); setEmail(session.visitor.email ?? '');
      setTickets(page.tickets); setOlder(page.hasMore ? page.nextCursor : null);
      const restored = page.tickets[0] ?? null;
      chosen.current = restored?.id ?? null; setTicket(restored); setMessages([]);
      setEnteredCode(''); setRecovering(false); setRecovery(null); setCopyNotice('');
    });
  }

  async function copyRecovery() {
    if (!recovery) return;
    try { await navigator.clipboard.writeText(recovery.recoveryCode); setCopyNotice('Скопировано'); }
    catch { savedCode.current?.focus(); savedCode.current?.select(); setCopyNotice('Скопируйте выделенный код.'); }
  }

  function reply(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!ticket || !message.trim()) return;
    const current = ticket;
    const body = message.trim();
    const key = current.id + ':' + body;
    if (sending.current?.key !== key) sending.current = { key, id: crypto.randomUUID() };
    const clientMessageId = sending.current.id;
    void perform(async signal => {
      const result = await bridge<{ message: CentralMessage }>(`tickets/${current.id}/messages`, { body, clientMessageId }, signal);
      if (signal.aborted) return;
      followMessages.current = true;
      setMessages(previous => mergeMessages(previous, [result.message])); setMessage(''); sending.current = null;
    });
  }

  return <dialog ref={dialogRef} id="technical-support" className="site-support-dialog" aria-labelledby="support-title"
    onClose={() => { mutation.current?.abort(); setRecovery(null); setEnteredCode(''); setCopyNotice(''); }}>
    <header className="site-support-heading">
      <span className="site-support-mark"><Icon name="support" size={22} /></span>
      <div><h2 id="support-title">Техническая поддержка</h2>
        <p role="status">{ticket && !recovering ? statusLabels[ticket.status] ?? ticket.status : 'Команда CDEK FM'}</p></div>
      <button type="button" className="site-support-close" aria-label="Закрыть" onClick={() => dialogRef.current?.close()}>
        <Icon name="close" size={21} />
      </button>
    </header>
    {error && <p className="site-support-error" role="alert">{error} <button type="button" onClick={() => setReload(value => value + 1)} disabled={busy}>Повторить загрузку</button></p>}
    <div className="site-support-content">
    {visitor === undefined ? <p className="site-support-loading" role="status">{error ? 'Поддержка временно недоступна.' : 'Открываем поддержку…'}</p> : <>
    {!!tickets.length && !recovering && <div className="site-support-form site-support-switcher">
      <label>Ваши обращения<select aria-label="Ваши обращения" value={ticket?.id ?? ''} disabled={busy} onChange={event => {
        const selected = tickets.find(item => item.id === Number(event.target.value)) ?? null;
        chosen.current = selected?.id ?? null; setTicket(selected); setMessages([]); setMessage(''); setError(''); setRecovery(null); setCopyNotice('');
      }}><option value="">Новое обращение</option>{tickets.map(item => <option key={item.id} value={item.id}>
        {item.subject}{item.createdAt ? ' · ' + ticketDate.format(new Date(item.createdAt)) : ''}
      </option>)}</select></label>
      {older !== null && <button type="button" disabled={busy} onClick={() => void perform(async signal => {
        const page = await bridge<TicketPage>('tickets?before=' + older, undefined, signal);
        if (!signal.aborted) { setTickets(previous => [...previous, ...page.tickets.filter(item => !previous.some(old => old.id === item.id))]); setOlder(page.hasMore ? page.nextCursor : null); }
      })}>Показать прежние обращения</button>}
    </div>}
    {recovering ? <form className="site-support-form site-support-intake" onSubmit={recover}>
      <label>Код восстановления<input name="recoveryCode" autoComplete="off" autoCapitalize="characters" spellCheck={false}
        autoFocus minLength={4} maxLength={4} pattern="[A-HJ-NP-Za-hj-np-z2-9]{4}" required value={enteredCode} readOnly={busy}
        onChange={event => setEnteredCode(event.currentTarget.value.toUpperCase())} /></label>
      <button className="site-support-submit" disabled={busy || enteredCode.length !== 4}>{busy ? 'Восстанавливаем…' : 'Восстановить чат'}</button>
      <button className="site-support-text-button" type="button" disabled={busy} onClick={() => { setRecovering(false); setEnteredCode(''); setError(''); }}>К новому обращению</button>
    </form> : !ticket ? <form className="site-support-form site-support-intake" onSubmit={event => void send(event)}>
      <label>Ваше имя<input name="name" autoComplete="name" maxLength={120} required value={name} readOnly={busy} onChange={event => setName(event.target.value)} /></label>
      <label>Email для связи
        <input type="email" name="email" autoComplete="email" maxLength={254} required value={email} readOnly={busy}
          onChange={event => setEmail(event.currentTarget.value)} />
      </label>
      <label>Тема<select name="subject" required value={subject} disabled={busy} onChange={event => setSubject(event.currentTarget.value)}>
        <option value="" disabled>Выберите тему</option>{subjects.map(value => <option key={value} value={value}>{value}</option>)}
      </select></label>
      <label>Сообщение
        <textarea name="description" rows={5} maxLength={supportDescriptionLimit} required value={description}
          readOnly={busy} onChange={event => setDescription(event.currentTarget.value)} />
      </label>
      <button className="site-support-submit" type="submit" disabled={busy || !description.trim() || !name.trim() || !email.trim() || !subject}>
        {busy ? 'Отправляем…' : 'Начать чат'}
      </button>
      <button className="site-support-text-button" type="button" disabled={busy} onClick={() => {
        setRecovering(true); setError(''); setEnteredCode(''); setRecovery(null);
      }}>У меня есть код</button>
      <p>Ответ поддержки появится в этом окне. Переписка доступна в текущем браузерном сеансе.</p>
    </form> : <div className="site-support-conversation">
      <div className="site-support-conversation-heading">
        <strong className="site-support-subject">{ticket.subject}</strong>
        {!recovery && <button className="site-support-text-button" type="button" disabled={busy} onClick={() => void perform(async signal => {
          const code = await bridge<SupportRecoveryCode>('session/recovery-code', {}, signal);
          if (!signal.aborted) { setRecovery(code); setCopyNotice(''); }
        })}>Показать код восстановления</button>}
      </div>
      {recovery && <section className="site-support-recovery" aria-labelledby="support-recovery-title">
        <header><h3 id="support-recovery-title">Сохраните код</h3>
          <time dateTime={recovery.expiresAt}>До {expiryDate.format(new Date(recovery.expiresAt))}</time></header>
        <div><input ref={savedCode} aria-label="Ваш код восстановления" value={recovery.recoveryCode} readOnly autoComplete="off" />
          <button type="button" className="site-support-text-button" onClick={() => void copyRecovery()}>Скопировать</button>
          <button type="button" className="site-support-text-button" onClick={() => { setRecovery(null); setCopyNotice(''); }}>Готово</button></div>
        <p>На другом устройстве выберите «У меня есть код». Код действует семь дней.</p>
        {copyNotice && <p role="status">{copyNotice}</p>}
      </section>}
      <ol ref={messageList} className="site-support-messages" aria-label="Переписка" aria-live="polite" aria-relevant="additions text"
        onScroll={event => {
          const list = event.currentTarget;
          followMessages.current = list.scrollHeight - list.scrollTop - list.clientHeight < 72;
        }}>
        {messages.map(item => <li className="site-support-message" data-own={item.authorType === 'visitor'} key={item.id}>
          <strong>{item.authorType === 'visitor' ? 'Вы' : item.authorName}</strong>
          <p>{item.body}</p>
          <time dateTime={item.createdAt} title={new Date(item.createdAt).toLocaleString('ru-RU')}>
            {new Date(item.createdAt).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' })}
          </time>
        </li>)}
      </ol>
      {ticket.status !== 'CLOSED' ? <form className="site-support-form site-support-composer" onSubmit={reply}>
        <label><span>Сообщение поддержке</span><textarea rows={2} maxLength={4000} value={message} required readOnly={busy}
          placeholder="Напишите сообщение…" onChange={event => setMessage(event.target.value)}
          onKeyDown={event => {
            if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
              event.preventDefault();
              if (!busy && message.trim()) event.currentTarget.form?.requestSubmit();
            }
          }} /></label>
        <button className="site-support-submit" disabled={busy || !message.trim()} aria-label={busy ? 'Отправляем сообщение' : 'Отправить сообщение'}>
          <Icon name="send" size={21} />
        </button>
      </form> : <p className="site-support-closed">Обращение закрыто. Переписка сохранена — вы можете создать новое обращение.</p>}
    </div>}
    </>}
    </div>
  </dialog>;
}

type TicketPage = { tickets: CentralTicket[]; hasMore: boolean; nextCursor: number | null };
class SupportError extends Error {
  constructor(message: string, public status: number, public code?: string) { super(message); }
}
async function bridge<T>(path: string, body?: object, signal?: AbortSignal): Promise<T> {
  const response = await fetch('/support-api/' + path, { method: body === undefined ? 'GET' : 'POST',
    cache: 'no-store', credentials: 'same-origin', signal,
    ...(body === undefined ? {} : { headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }) });
  const result = await response.json() as { error?: string; code?: string };
  if (!response.ok) throw new SupportError(result.error || 'Не удалось связаться с поддержкой.', response.status, result.code);
  return result as T;
}
function mergeMessages(previous: CentralMessage[], next: CentralMessage[]) {
  const items = new Map(previous.map(item => [item.id, item]));
  next.forEach(item => items.set(item.id, item));
  return [...items.values()].sort((a, b) => a.id - b.id);
}
