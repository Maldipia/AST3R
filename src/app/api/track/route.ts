// src/app/api/track/route.ts
// Analytics ingest. POST only; ALWAYS answers 200 {ok:true} so shoppers never see errors.
// Drops bots by user agent, rate-limits per IP (in memory, IP never stored),
// whitelists event types, clips strings, then calls public.track_ingest with the service role.
import { NextRequest, NextResponse } from 'next/server';
import { createServiceClient } from '@/lib/supabase';

export const dynamic = 'force-dynamic';

const BOT_UA = /bot|crawl|spider|slurp|facebookexternalhit|facebookcatalog|meta-externalagent|preview|headless|lighthouse|pagespeed|gtmetrix|pingdom|uptime|monitor|curl|wget|python|axios|node-fetch|go-http|java\/|phantom|selenium|puppeteer|playwright/i;
const ALLOWED = new Set(['page_view','search','category_view','size_filter','brand_filter','add_to_cart',
  'remove_from_cart','begin_checkout','checkout_error','track_order_view','order_form_submit']);
const LIMIT = 240, WINDOW_MS = 10 * 60 * 1000;
const hits = new Map<string, { n: number; reset: number }>();

const OK = () => NextResponse.json({ ok: true });
const clip = (x: unknown, n: number) => (typeof x === 'string' && x ? x.slice(0, n) : undefined);

function rateLimited(ip: string, count: number): boolean {
  const now = Date.now();
  if (hits.size > 5000) hits.forEach((v, k) => { if (v.reset < now) hits.delete(k); });
  const h = hits.get(ip);
  if (!h || h.reset < now) { hits.set(ip, { n: count, reset: now + WINDOW_MS }); return count > LIMIT; }
  h.n += count;
  return h.n > LIMIT;
}

function device(ua: string): 'mobile' | 'tablet' | 'desktop' {
  if (/ipad|tablet|playbook|silk|(android(?!.*mobile))/i.test(ua)) return 'tablet';
  if (/mobi|iphone|ipod|android|blackberry|opera mini|iemobile/i.test(ua)) return 'mobile';
  return 'desktop';
}

export async function POST(req: NextRequest) {
  try {
    const ua = req.headers.get('user-agent') || '';
    if (!ua || BOT_UA.test(ua)) return OK();

    const body = JSON.parse((await req.text()).slice(0, 32_000));
    const events = Array.isArray(body?.events) ? body.events.slice(0, 25) : [];
    const clean = events
      .filter((e: any) => e && ALLOWED.has(e.t))
      .map((e: any) => {
        let d: Record<string, unknown> | undefined;
        if (e.d && typeof e.d === 'object' && !Array.isArray(e.d) && JSON.stringify(e.d).length <= 1000) d = e.d;
        return { t: e.t, p: clip(e.p, 300), ic: clip(e.ic, 40), sku: clip(e.sku, 40), on: clip(e.on, 40), d, ts: clip(e.ts, 40) };
      });
    if (clean.length === 0) return OK();

    const ip = (req.headers.get('x-forwarded-for') || '').split(',')[0].trim() || req.headers.get('x-real-ip') || 'unknown';
    if (rateLimited(ip, clean.length)) return OK();

    const a = body?.attr && typeof body.attr === 'object' ? body.attr : null;
    const payload = {
      v: clip(body?.v, 64), s: clip(body?.s, 64),
      device: device(ua),
      country: clip(req.headers.get('x-vercel-ip-country') || '', 2),
      attr: a ? {
        landing: clip(a.landing, 300), ref: clip(a.ref, 300),
        utm_source: clip(a.utm_source, 80), utm_medium: clip(a.utm_medium, 80),
        utm_campaign: clip(a.utm_campaign, 120), src: clip(a.src, 40),
      } : undefined,
      events: clean,
    };

    const supabase = createServiceClient();
    await supabase.rpc('track_ingest', { payload });
  } catch { /* never surface errors to shoppers */ }
  return OK();
}

export function GET() { return new NextResponse(null, { status: 405 }); }
