export const dynamic = 'force-dynamic';

// Store totals for the owner's private assistant. Read-only. The query asks only
// for statuses, amounts, dates and stock: never names, contacts or addresses.
import { NextRequest, NextResponse } from 'next/server';
import { createServiceClient } from '@/lib/supabase';
import { allowed, summary, type SalesRow } from '@/lib/dzai-summary';
import { manilaDate } from '@/lib/daily-report';
import type { AdminOrder, AdminProduct } from '@/components/admin/adminData';

const PAGE = 1000, DAY = 86400000;
const reply = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: { 'Cache-Control': 'private, no-store' } });

export async function GET(req: NextRequest) {
  if (!allowed(req.headers.get('authorization'), process.env.DZAI_READ_KEY_HASH)) return reply({ error: 'unauthorized' }, 401);
  try {
    const now = new Date(), db = createServiceClient();
    const monthStart = `${manilaDate(now).slice(0, 7)}-01`, weekStart = manilaDate(+now - 6 * DAY);
    const since = new Date(`${monthStart < weekStart ? monthStart : weekStart}T00:00:00+08:00`).toISOString();
    const all = async (page: (from: number, to: number) => PromiseLike<{ data: unknown[] | null; error: { message: string } | null }>) => {
      const rows: unknown[] = [];
      for (let from = 0; ; from += PAGE) {
        const { data, error } = await page(from, from + PAGE - 1);
        if (error) throw new Error(error.message);
        rows.push(...(data || []));
        if ((data || []).length < PAGE) return rows;
      }
    };
    const [recent, open, products, reviews] = await Promise.all([
      all((a, b) => db.from('orders').select('status,total_amount,created_at').gte('created_at', since).order('created_at').order('id').range(a, b)),
      all((a, b) => db.from('orders').select('status,total_amount,created_at,payment_method_type,payments(payment_method,status)').in('status', ['pending', 'paid', 'processing']).order('created_at').order('id').range(a, b)),
      all((a, b) => db.from('products').select('status,inventory(quantity),size_inventory(size,quantity)').eq('status', 'active').order('id').range(a, b)),
      db.from('reviews').select('id', { count: 'exact', head: true }).eq('verified', false),
    ]);
    if (reviews.error) throw new Error(reviews.error.message);
    return reply(summary(recent as SalesRow[], open as AdminOrder[], products as AdminProduct[], reviews.count || 0, now));
  } catch (e) {
    console.error('dzai summary: FAILED', e instanceof Error ? e.message : e);
    return reply({ error: 'summary failed' }, 500);
  }
}
