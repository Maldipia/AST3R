export const dynamic = 'force-dynamic';

// Daily sales totals to the owner, sent just after midnight Manila by Vercel cron.
// Vercel adds "Authorization: Bearer <CRON_SECRET>" itself. Read-only.
import { NextRequest, NextResponse } from 'next/server';
import { createServiceClient } from '@/lib/supabase';
import { sendOwnerDailyReport } from '@/lib/email';
import { period, summarize, Row } from '@/lib/daily-report';

const PAGE = 1000;

export async function GET(req: NextRequest) {
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.get('authorization') !== `Bearer ${secret}`) {
    return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  }
  try {
    const p = period(new Date());
    const supabase = createServiceClient();
    const since = new Date(`${p.prevStart}T00:00:00+08:00`).toISOString();
    const orders: Row[] = [];
    for (let from = 0; ; from += PAGE) {
      const { data, error } = await supabase.from('orders').select('status,total_amount,created_at')
        .gte('created_at', since).order('created_at').order('id').range(from, from + PAGE - 1);
      if (error) throw new Error(error.message);
      orders.push(...(data as Row[]));
      if (data.length < PAGE) break;
    }
    const open = async (status: string) => {
      const { count, error } = await supabase.from('orders').select('id', { count: 'exact', head: true }).eq('status', status);
      if (error) throw new Error(error.message);
      return count || 0;
    };
    const [pending, paid] = await Promise.all([open('pending'), open('paid')]);
    const sent = await sendOwnerDailyReport({ period: p, totals: summarize(orders, p), pending, paid });
    if (!sent.ok) throw new Error('email was not accepted');
    return NextResponse.json({ ok: true, date: p.day });
  } catch (e) {
    console.error('daily report: FAILED', e instanceof Error ? e.message : e);
    return NextResponse.json({ error: 'report failed' }, { status: 500 });
  }
}
