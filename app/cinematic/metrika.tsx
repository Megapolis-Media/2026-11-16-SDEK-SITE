'use client';
import { useEffect } from 'react';
import { metrikaId } from '../metrika-import';
type Counter = ((...args: unknown[]) => void) & { a?: unknown[][]; l?: number };
declare global { interface Window { ym?: Counter; cdekMetrika?: string } }
let current: { key: string; goal: (name: string) => void; dispose: () => void } | undefined;
let disposal: ReturnType<typeof setTimeout> | undefined;
let bootstrap: Counter | undefined;
export function metric(goal: 'chat_message' | 'track_request' | 'radio_play' | 'video_open') {
  current?.goal(goal);
}
export function startMetrika(id: string, webvisor: boolean, diagnostic: string | null) {
  clearTimeout(disposal);
  const key = JSON.stringify([id, webvisor, diagnostic]);
  if (current?.key !== key) {
    current?.dispose();
    if (!window.ym) {
      const queue: Counter = (...args) => { (queue.a ??= []).push(args); };
      queue.a = [];
      queue.l = Date.now(); bootstrap = queue; window.ym = queue;
    }
    let initialized = false;
    const pendingGoals: string[] = [];
    const report = (state: string) => {
      if (diagnostic) window.parent.postMessage({ type: 'cdek-metrika-check', nonce: diagnostic, id, state }, window.location.origin);
    };
    const event = 'yacounter' + id + 'inited';
    const timer = setTimeout(() => report('Счётчик не подтвердил инициализацию за 15 секунд. Проверьте блокировщик и настройки доступа.'), 15000);
    const ready = () => { clearTimeout(timer); report('initialized'); };
    document.addEventListener(event, ready);
    const script = document.createElement('script');
    script.async = true; script.src = 'https://mc.yandex.ru/metrika/tag.js?id=' + id; script.dataset.cdekMetrika = '';
    script.onerror = () => { clearTimeout(timer); report('Не удалось загрузить скрипт Яндекса. Проверьте сеть, CSP и блокировщик.'); };
    script.onload = () => {
      report('loaded'); initialized = true;
      if (!diagnostic) window.cdekMetrika = id;
      for (const goal of pendingGoals.splice(0)) window.ym?.(Number(id), 'reachGoal', goal);
    };
    // The tag reads the bootstrap queue as soon as its script executes.
    const counter = window.ym;
    const queue = counter === bootstrap ? counter.a : undefined;
    const index = queue?.length ?? 0;
    counter(Number(id), 'init', { ssr: true, webvisor: diagnostic ? false : webvisor,
      clickmap: true, ecommerce: 'dataLayer', referrer: document.referrer, url: window.location.href,
      accurateTrackBounce: true, trackLinks: true, triggerEvent: true, ...(diagnostic ? { defer: true } : {}) });
    const queuedInit = queue?.[index];
    document.head.appendChild(script);
    current = { key, goal: name => {
      if (diagnostic) return;
      if (initialized) window.ym?.(Number(id), 'reachGoal', name);
      else if (pendingGoals.length < 50) pendingGoals.push(name);
    }, dispose: () => {
      clearTimeout(timer); script.onload = script.onerror = null; script.remove();
      document.removeEventListener(event, ready);
      const pending = !initialized && queuedInit && window.ym === counter ? (queue?.indexOf(queuedInit) ?? -1) : -1;
      if (pending >= 0) queue?.splice(pending, 1);
      else window.ym?.(Number(id), 'destruct');
      delete window.cdekMetrika;
    } };
  }
  return () => { disposal = setTimeout(() => { current?.dispose(); current = undefined; }, 0); };
}
export function Metrika({ id, enabled, webvisor, editorial }: { id: string; enabled: boolean; webvisor: boolean; editorial: boolean }) {
  useEffect(() => {
    const nonce = new URLSearchParams(location.search).get('metrika-check');
    const diagnostic = editorial && nonce && /^[a-f\d-]{36}$/.test(nonce) ? nonce : null;
    if (nonce && (!diagnostic || !enabled || !metrikaId.test(id))) {
      window.parent.postMessage({ type: 'cdek-metrika-check', nonce, id, state: 'Проверка недоступна: нужен вход в редакцию и сохранённый включённый счётчик.' }, location.origin);
      return;
    }
    const production = ['cdek-fm.ru', 'www.cdek-fm.ru'].includes(location.hostname) && location.protocol === 'https:';
    if (!enabled || !metrikaId.test(id) || (!diagnostic && (editorial || !production))) return;
    return startMetrika(id, webvisor, diagnostic);
  }, [id, enabled, webvisor, editorial]);
  // No noscript pixel: it would record local previews and editorial visits before client guards.
  return null;
}
