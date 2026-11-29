// src/lib/analytics.ts
// AST3R real-visitor tracker (fire-and-forget, no cookies, no personal data).
// - visitor id: random 24-char token in localStorage; session id: random token in sessionStorage
// - HUMAN GATE: events are queued but NOTHING is sent until the first real interaction
//   (pointerdown / pointermove / touchstart / scroll / keydown / wheel). Bots and link
//   previewers never interact, so they never reach the database.
// - Flush every 5 s, at 20 queued events, and on pagehide / visibilitychange=hidden.
//   sendBeacon, falling back to fetch keepalive. Max 25 events per batch.
// - Muted for automated browsers (navigator.webdriver), the owner flag, and /admin paths.
// - Purchases are NOT sent from the browser; the server records them when an order is placed.

export type TrackEvent =
  | 'page_view' | 'search' | 'category_view' | 'size_filter' | 'brand_filter'
  | 'add_to_cart' | 'remove_from_cart' | 'begin_checkout' | 'checkout_error'
  | 'track_order_view' | 'order_form_submit';

type Queued = { t: TrackEvent; p?: string; ic?: string; sku?: string; on?: string; d?: Record<string, unknown>; ts: string };

const VID_KEY = 'ast3r_vid';
const SID_KEY = 'ast3r_sid';
const OWNER_KEY = 'ast3r_owner';
const ATTR_SENT_KEY = 'ast3r_attr_sent';
const LANDING_KEY = 'ast3r_landing';
const OWN_HOSTS = ['ast3r.store', 'www.ast3r.store'];
const GATE_EVENTS = ['pointerdown', 'pointermove', 'touchstart', 'scroll', 'keydown', 'wheel'];

let queue: Queued[] = [];
let human = false;
let started = false;

function rid(len = 24): string {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
  const a = new Uint8Array(len);
  crypto.getRandomValues(a);
  return Array.from(a, x => chars[x % chars.length]).join('');
}

function store(kind: 'local' | 'session') {
  try { return kind === 'local' ? window.localStorage : window.sessionStorage; } catch { return null; }
}

function muted(): boolean {
  if (typeof window === 'undefined') return true;
  if ((navigator as any).webdriver) return true;
  if (location.pathname.startsWith('/admin')) return true;
  return store('local')?.getItem(OWNER_KEY) === '1';
}

export function getIds(): { visitorId: string | null; sessionId: string | null } {
  if (typeof window === 'undefined') return { visitorId: null, sessionId: null };
  return { visitorId: store('local')?.getItem(VID_KEY) ?? null, sessionId: store('session')?.getItem(SID_KEY) ?? null };
}

/** Call on admin login so the owner's own browsing is never counted. */
export function markOwner() {
  store('local')?.setItem(OWNER_KEY, '1');
  queue = [];
}

function ids() {
  const ls = store('local'), ss = store('session');
  let v = ls?.getItem(VID_KEY); if (!v) { v = rid(24); ls?.setItem(VID_KEY, v); }
  let s = ss?.getItem(SID_KEY); if (!s) { s = rid(24); ss?.setItem(SID_KEY, s); }
  return { v, s };
}

function referrerHost(ref: string): string {
  try { return new URL(ref).hostname.toLowerCase(); } catch { return ''; }
}

function attribution() {
  const ss = store('session');
  const landing = ss?.getItem(LANDING_KEY) || location.pathname + location.search;
  const url = new URL(landing, location.origin);
  let ref = document.referrer || '';
  const host = referrerHost(ref);
  if (!host || OWN_HOSTS.includes(host) || host === location.hostname) ref = '';  // own domain = no referrer
  const utm_source = url.searchParams.get('utm_source') || '';
  const utm_medium = url.searchParams.get('utm_medium') || '';
  const utm_campaign = url.searchParams.get('utm_campaign') || '';
  // Referrer wins over utm for the big social platforms.
  let src = '';
  const h = ref ? referrerHost(ref) : '';
  if (h && (/(^|\.)facebook\./.test(h) || h.startsWith('fb.') || h.endsWith('fb.com') || h.endsWith('fb.me') || h.includes('messenger'))) src = 'facebook';
  else if (h && h.includes('instagram')) src = 'instagram';
  else if (h && h.includes('tiktok')) src = 'tiktok';
  else if (utm_source) src = utm_source;
  else src = ref ? 'referral' : 'direct';
  return { landing: url.pathname, ref, utm_source, utm_medium, utm_campaign, src };
}

function send(body: string) {
  try {
    if (navigator.sendBeacon && navigator.sendBeacon('/api/track', new Blob([body], { type: 'application/json' }))) return;
  } catch { /* fall through */ }
  try { fetch('/api/track', { method: 'POST', body, keepalive: true, headers: { 'Content-Type': 'application/json' } }).catch(() => {}); } catch { /* ignore */ }
}

function flush() {
  if (!human || queue.length === 0 || muted()) return;
  const { v, s } = ids();
  const ss = store('session');
  while (queue.length) {
    const batch = queue.splice(0, 25);
    const payload: Record<string, unknown> = { v, s, events: batch };
    if (ss?.getItem(ATTR_SENT_KEY) !== s) { payload.attr = attribution(); ss?.setItem(ATTR_SENT_KEY, s); }
    send(JSON.stringify(payload));
  }
}

function onHuman() {
  if (human) return;
  human = true;
  GATE_EVENTS.forEach(ev => window.removeEventListener(ev, onHuman, true));
  flush();
}

function start() {
  if (started || typeof window === 'undefined') return;
  started = true;
  const ss = store('session');
  if (ss && !ss.getItem(LANDING_KEY)) ss.setItem(LANDING_KEY, location.pathname + location.search);
  GATE_EVENTS.forEach(ev => window.addEventListener(ev, onHuman, { capture: true, passive: true }));
  setInterval(flush, 5000);
  window.addEventListener('pagehide', flush);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') flush(); });
}

function clip(x: unknown, n = 120): string | undefined {
  if (x === undefined || x === null || x === '') return undefined;
  return String(x).slice(0, n);
}

/** Queue an analytics event. Safe to call anywhere; no-ops on the server and when muted. */
export function track(t: TrackEvent, data: { p?: string; ic?: string; sku?: string; on?: string; d?: Record<string, unknown> } = {}) {
  if (typeof window === 'undefined' || muted()) return;
  start();
  queue.push({ t, p: clip(data.p, 300), ic: clip(data.ic, 40), sku: clip(data.sku, 40), on: clip(data.on, 40), d: data.d, ts: new Date().toISOString() });
  if (queue.length > 200) queue = queue.slice(-200);
  if (queue.length >= 20) flush();
}

// Start listening for the first human interaction as soon as the page loads,
// so an early tap/scroll is not missed before the first event is queued.
if (typeof window !== 'undefined') start();
