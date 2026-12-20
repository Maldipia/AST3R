// Totals for the owner's daily sales email. No customer details are read.
// Sales are all orders that are not cancelled, by the date they were created.
const DAY = 86400000, MNL = 8 * 3600000;
export type Row = { status: string | null; total_amount: number | string | null; created_at: string };
export const manilaDate = (t: number | string | Date) => new Date(+new Date(t) + MNL).toISOString().slice(0, 10);

// `day` is yesterday in Manila. The comparison is the same number of days last month.
export function period(now: Date) {
  const day = manilaDate(+now - DAY);
  const [y, m, d] = day.split('-').map(Number);
  const iso = (Y: number, M: number, D: number) => new Date(Date.UTC(Y, M, D)).toISOString().slice(0, 10);
  const lastOfPrev = new Date(Date.UTC(y, m - 1, 0)).getUTCDate();
  return { day, monthStart: iso(y, m - 1, 1), prevStart: iso(y, m - 2, 1), prevEnd: iso(y, m - 2, Math.min(d, lastOfPrev)) };
}

export function summarize(orders: Row[], p: ReturnType<typeof period>) {
  const sum = (from: string, to: string) => {
    const l = orders.filter(o => { const d = manilaDate(o.created_at); return d >= from && d <= to; });
    const ok = l.filter(o => o.status !== 'cancelled');
    return { orders: ok.length, cancelled: l.length - ok.length, total: ok.reduce((s, o) => s + Number(o.total_amount || 0), 0) };
  };
  return { day: sum(p.day, p.day), month: sum(p.monthStart, p.day), prev: sum(p.prevStart, p.prevEnd) };
}
