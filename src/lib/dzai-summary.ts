// Read-only store totals for the owner's private assistant screen. Counts and
// totals only. Queues and stock follow the admin page's own rules (adminData).
import { createHash, timingSafeEqual } from 'node:crypto';
import { orderQueue, stockOf, LOW_STOCK, type AdminOrder, type AdminProduct } from '@/components/admin/adminData';
import { manilaDate } from '@/lib/daily-report';

const DAY = 86400000;
export type SalesRow = { status: string | null; total_amount: number | string | null; created_at: string };

// Only the SHA-256 of the key is stored on the server.
export function allowed(header: string | null, hash: string | undefined) {
  const m = /^Bearer (\S{32,200})$/.exec(header || '');
  if (!m || !/^[a-f0-9]{64}$/.test(hash || '')) return false;
  return timingSafeEqual(createHash('sha256').update(m[1]).digest(), Buffer.from(hash as string, 'hex'));
}

export function summary(recent: SalesRow[], open: AdminOrder[], products: AdminProduct[], reviewsToCheck: number, now: Date) {
  const add = (l: { total_amount: number | string | null }[]) => Math.round(l.reduce((s, o) => s + Number(o.total_amount || 0), 0) * 100) / 100;
  const today = manilaDate(now), yesterday = manilaDate(+now - DAY);
  const sales = (from: string, to = today) => {
    const l = recent.filter(o => { const d = manilaDate(o.created_at); return o.status !== 'cancelled' && d >= from && d <= to; });
    return { orders: l.length, total: add(l) };
  };
  const group = (q: string) => {
    const l = open.filter(o => orderQueue(o) === q);
    const oldest = l.reduce((a, o) => Math.min(a, +new Date(o.created_at)), +now);
    return { orders: l.length, total: add(l), oldestDays: l.length ? Math.floor((+now - oldest) / DAY) : 0 };
  };
  const live = products.filter(p => p.status === 'active').map(stockOf);
  return {
    at: now.toISOString(), date: today,
    today: sales(today), yesterday: sales(yesterday, yesterday), last7: sales(manilaDate(+now - 6 * DAY)), month: sales(`${today.slice(0, 7)}-01`),
    waiting: { verify: group('verify'), toShip: group('toship') },
    reviewsToCheck,
    stock: { products: live.length, pieces: live.reduce((s, n) => s + Math.max(0, n), 0), low: live.filter(n => n > 0 && n <= LOW_STOCK).length, soldOut: live.filter(n => n <= 0).length },
  };
}
