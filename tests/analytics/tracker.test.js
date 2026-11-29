const { JSDOM } = require('jsdom');
function env({ url='https://www.ast3r.store/p/AST-KID-008?utm_source=social', referrer='https://l.facebook.com/', webdriver=false, owner=false } = {}) {
  const dom = new JSDOM('<!doctype html><body></body>', { url, referrer: referrer || undefined, pretendToBeVisual: true });
  const w = dom.window; const sent = [];
  Object.defineProperty(w.navigator, 'webdriver', { value: webdriver });
  w.navigator.sendBeacon = (u, blob) => { sent.push(blob); return true; };
  if (owner) w.localStorage.setItem('ast3r_owner', '1');
  global.window = w; global.document = w.document; global.location = w.location; Object.defineProperty(globalThis, 'navigator', { value: w.navigator, configurable: true, writable: true });
  global.crypto = require('crypto').webcrypto; global.Blob = require('buffer').Blob; global.fetch = () => Promise.resolve();
  delete require.cache[require.resolve('./analytics.js')];
  const a = require('./analytics.js');
  return { w, a, sent };
}
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function body(blob) { return JSON.parse(await blob.text()); }
(async () => {
  const out = [];
  // 1. no interaction for 6 s -> nothing sent
  let e = env(); e.a.track('page_view', { p: '/p/AST-KID-008', ic: 'AST-KID-008' }); await sleep(6000);
  out.push(['1 untouched page, 6s (>5s flush)', e.sent.length === 0 ? 'PASS 0 sent' : 'FAIL ' + e.sent.length]);
  // 2. scroll -> one batch with attribution
  e.w.dispatchEvent(new e.w.Event('scroll')); await sleep(50);
  const b = e.sent.length ? await body(e.sent[0]) : null;
  out.push(['2 after scroll', b && b.events.length === 1 && b.attr && b.attr.src === 'facebook' && b.attr.landing === '/p/AST-KID-008' && b.v.length === 24 ? 'PASS ' + JSON.stringify(b.attr) : 'FAIL ' + JSON.stringify(b)]);
  // 3. second batch in same session carries no attribution
  e.a.track('add_to_cart', { ic: 'AST-KID-008' }); e.w.dispatchEvent(new e.w.Event('pagehide')); await sleep(20);
  const b2 = e.sent[1] ? await body(e.sent[1]) : null;
  out.push(['3 next batch: no repeated attribution, same ids', b2 && !b2.attr && b2.v === b.v && b2.s === b.s ? 'PASS' : 'FAIL ' + JSON.stringify(b2)]);
  // 4. own-domain referrer counts as no referrer
  e = env({ url: 'https://www.ast3r.store/store', referrer: 'https://ast3r.store/' }); e.a.track('page_view', { p: '/store' }); e.w.dispatchEvent(new e.w.Event('pointerdown')); await sleep(20);
  const b4 = await body(e.sent[0]); out.push(['4 own-domain referrer', b4.attr.ref === '' && b4.attr.src === 'direct' ? 'PASS direct' : 'FAIL ' + JSON.stringify(b4.attr)]);
  // 5. webdriver -> muted
  e = env({ webdriver: true }); e.a.track('page_view', { p: '/' }); e.w.dispatchEvent(new e.w.Event('scroll')); await sleep(5200);
  out.push(['5 automated browser (webdriver)', e.sent.length === 0 ? 'PASS muted' : 'FAIL']);
  // 6. owner flag -> muted
  e = env({ owner: true }); e.a.track('page_view', { p: '/' }); e.w.dispatchEvent(new e.w.Event('scroll')); await sleep(20);
  out.push(['6 owner flag set', e.sent.length === 0 ? 'PASS muted' : 'FAIL']);
  // 7. /admin path -> muted
  e = env({ url: 'https://www.ast3r.store/admin' }); e.a.track('page_view', { p: '/admin' }); e.w.dispatchEvent(new e.w.Event('scroll')); await sleep(20);
  out.push(['7 /admin path', e.sent.length === 0 ? 'PASS muted' : 'FAIL']);
  // 8. 30 events after interaction -> batches of max 25
  e = env({ url: 'https://www.ast3r.store/', referrer: '' }); e.w.dispatchEvent(new e.w.Event('keydown'));
  for (let i = 0; i < 30; i++) e.a.track('page_view', { p: '/x' + i }); e.w.dispatchEvent(new e.w.Event('pagehide')); await sleep(20);
  const sizes = []; for (const s of e.sent) sizes.push((await body(s)).events.length);
  out.push(['8 batching (30 events)', sizes.every(n => n <= 25) && sizes.reduce((a, b) => a + b, 0) === 30 ? 'PASS ' + sizes.join('+') : 'FAIL ' + sizes]);
  // 9. markOwner() stops tracking immediately
  e = env({ url: 'https://www.ast3r.store/', referrer: '' }); e.a.track('page_view', { p: '/' }); e.a.markOwner(); e.w.dispatchEvent(new e.w.Event('scroll')); await sleep(20);
  out.push(['9 markOwner() on admin login', e.sent.length === 0 ? 'PASS queue dropped' : 'FAIL']);
  for (const [k, v] of out) console.log(k.padEnd(48), v);
  process.exit(0);
})();
