'use client';
// Admin → Analytics → Visitors. Real visitors only: bot sessions are excluded
// by public.analytics_summary (admins only). Orders/revenue come from the orders table.
import { useEffect, useState, useCallback } from 'react';
import { supabase } from '@/lib/supabase';
import { formatPrice } from '@/lib/utils';

type Range = 'today' | '7d' | '30d';
const SOURCE_LABEL: Record<string, string> = {
  facebook: 'Facebook', instagram: 'Instagram', tiktok: 'TikTok', google: 'Google',
  direct: 'Direct', referral: 'Referral',
};
const DEVICE_LABEL: Record<string, string> = { mobile: 'Mobile', desktop: 'Desktop', tablet: 'Tablet', unknown: 'Unknown' };

function manilaMidnight(daysAgo: number): Date {
  const now = new Date();
  const manila = new Date(now.toLocaleString('en-US', { timeZone: 'Asia/Manila' }));
  manila.setHours(0, 0, 0, 0);
  manila.setDate(manila.getDate() - daysAgo);
  const offsetMs = now.getTime() - new Date(now.toLocaleString('en-US', { timeZone: 'Asia/Manila' })).getTime();
  return new Date(manila.getTime() + offsetMs);
}

function bounds(r: Range) {
  const days = r === 'today' ? 1 : r === '7d' ? 7 : 30;
  const from = manilaMidnight(days - 1);
  const to = new Date(Date.now() + 60_000);
  const prevFrom = new Date(from.getTime() - days * 86_400_000);
  return { from, to, prevFrom, prevTo: from };
}

function delta(cur: number, prev?: number) {
  if (prev === undefined || prev === null) return null;
  if (prev === 0) return cur > 0 ? { text: 'new', up: true } : null;
  const pct = Math.round(((cur - prev) / prev) * 100);
  return { text: `${pct > 0 ? '+' : ''}${pct}% vs prev`, up: pct >= 0 };
}

export default function AdminVisitors() {
  const [range, setRange] = useState<Range>('7d');
  const [data, setData] = useState<any>(null);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    const b = bounds(range);
    const { data: res, error: err } = await supabase.rpc('analytics_summary', {
      p_from: b.from.toISOString(), p_to: b.to.toISOString(),
      p_prev_from: b.prevFrom.toISOString(), p_prev_to: b.prevTo.toISOString(),
    });
    if (err) { setError('Could not load visitor analytics'); return; }
    setError(''); setData(res);
  }, [range]);

  useEffect(() => { load(); const t = setInterval(load, 60_000); return () => clearInterval(t); }, [load]);

  const c = data?.cards || {};
  const p = data?.prev || {};
  const sources = Object.entries((data?.sources || {}) as Record<string, number>).sort((a, b) => b[1] - a[1]);
  const srcTotal = sources.reduce((s, [, n]) => s + n, 0);
  const devices = Object.entries((data?.devices || {}) as Record<string, number>).sort((a, b) => b[1] - a[1]);
  const devTotal = devices.reduce((s, [, n]) => s + n, 0);
  const chart: { day: string; visitors: number; orders: number }[] = data?.chart || [];
  const maxV = Math.max(1, ...chart.map(d => d.visitors));
  const f = data?.funnel || {};

  const cards = [
    { label: 'Unique visitors', value: c.unique_visitors ?? 0, d: delta(c.unique_visitors ?? 0, p.unique_visitors) },
    { label: 'Sessions',        value: c.sessions ?? 0,        d: delta(c.sessions ?? 0, p.sessions) },
    { label: 'Product views',   value: c.product_views ?? 0,   d: delta(c.product_views ?? 0, p.product_views) },
    { label: 'Orders',          value: c.orders ?? 0,          sub: c.sessions ? `${((c.orders / c.sessions) * 100).toFixed(1)}% of sessions` : '' },
    { label: 'Revenue',         value: formatPrice(c.revenue ?? 0), sub: 'from orders' },
  ];

  return (
    <div className="bg-white border border-gray-200 rounded-xl p-6 shadow-sm space-y-5">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="text-sm font-semibold text-gray-700 mr-1">Visitors</h3>
        <span className="inline-flex items-center gap-1.5 bg-green-50 text-green-700 text-xs font-medium px-2.5 py-1 rounded-full">
          <span className="w-1.5 h-1.5 rounded-full bg-green-500" />{data?.live_now ?? 0} browsing now
        </span>
        <span className="text-xs text-gray-400">Real visitors only · {c.bots_filtered ?? 0} bots filtered</span>
        <div className="ml-auto flex gap-1">
          {(['today', '7d', '30d'] as Range[]).map(r => (
            <button key={r} onClick={() => setRange(r)}
              className={`text-xs px-3 py-1.5 rounded-md border ${range === r ? 'bg-gray-900 text-white border-gray-900' : 'border-gray-200 text-gray-600 hover:border-gray-400'}`}>
              {r === 'today' ? 'Today' : r === '7d' ? '7 days' : '30 days'}
            </button>
          ))}
        </div>
      </div>

      {error && <p className="text-xs text-red-500">{error}</p>}
      {!data && !error && <p className="text-xs text-gray-400">Loading…</p>}

      {data && (
        <>
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
            {cards.map(k => (
              <div key={k.label} className="bg-gray-50 rounded-lg p-3">
                <p className="text-[11px] text-gray-400 uppercase tracking-wider">{k.label}</p>
                <p className="text-xl font-bold text-gray-900 mt-0.5">{typeof k.value === 'number' ? k.value.toLocaleString() : k.value}</p>
                {k.d && <p className={`text-[11px] ${k.d.up ? 'text-green-600' : 'text-red-500'}`}>{k.d.text}</p>}
                {k.sub && <p className="text-[11px] text-gray-400">{k.sub}</p>}
              </div>
            ))}
          </div>

          {chart.length > 1 && (
            <div>
              <p className="text-xs text-gray-400 mb-2">Daily visitors (bars) · orders (number above)</p>
              <div className="flex items-end gap-1.5 h-24">
                {chart.map(d => (
                  <div key={d.day} className="flex-1 flex flex-col items-center justify-end h-full" title={`${d.day}: ${d.visitors} visitors, ${d.orders} orders`}>
                    {d.orders > 0 && <span className="text-[10px] text-[#7A6433] font-medium">{d.orders}</span>}
                    <div className="w-full bg-gray-800 rounded-sm" style={{ height: `${Math.max(2, (d.visitors / maxV) * 100)}%` }} />
                  </div>
                ))}
              </div>
              <div className="flex justify-between text-[10px] text-gray-400 mt-1">
                <span>{chart[0]?.day}</span><span>{chart[chart.length - 1]?.day}</span>
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
            <div>
              <p className="text-xs font-semibold text-gray-600 mb-2">Traffic sources</p>
              {sources.length === 0 ? <p className="text-xs text-gray-400">No visitors yet in this period.</p> : (
                <div className="space-y-2">
                  {sources.map(([s, n]) => (
                    <div key={s} className="flex items-center gap-2 text-xs">
                      <span className="w-20 text-gray-600">{SOURCE_LABEL[s] || s}</span>
                      <div className="flex-1 h-2 bg-gray-100 rounded-full overflow-hidden">
                        <div className="h-full bg-brand-green rounded-full" style={{ width: `${(n / srcTotal) * 100}%` }} />
                      </div>
                      <span className="w-14 text-right text-gray-500">{n} · {Math.round((n / srcTotal) * 100)}%</span>
                    </div>
                  ))}
                </div>
              )}
              {devTotal > 0 && (
                <p className="text-xs text-gray-400 mt-3">
                  Devices · {devices.map(([d, n]) => `${DEVICE_LABEL[d] || d} ${Math.round((n / devTotal) * 100)}%`).join(' · ')}
                </p>
              )}
            </div>
            <div>
              <p className="text-xs font-semibold text-gray-600 mb-2">Shopping funnel</p>
              <div className="space-y-1.5 text-xs">
                {[
                  ['Sessions', f.sessions], ['Viewed a product', f.viewed_product], ['Added to bag', f.added_to_cart],
                  ['Started checkout', f.began_checkout], ['Placed order', f.purchased],
                ].map(([label, n]) => (
                  <div key={label as string} className="flex justify-between border-b border-gray-50 pb-1">
                    <span className="text-gray-600">{label}</span><span className="font-medium text-gray-900">{(n as number) ?? 0}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>

          <div>
            <p className="text-xs font-semibold text-gray-600 mb-2">Top products viewed</p>
            {(data.top_products || []).length === 0 ? <p className="text-xs text-gray-400">No product views yet in this period.</p> : (
              <table className="w-full text-xs">
                <thead><tr className="text-gray-400 text-left"><th className="font-normal pb-1">SKU</th><th className="font-normal pb-1">Product</th><th className="font-normal pb-1 text-right">Views</th><th className="font-normal pb-1 text-right">To bag</th></tr></thead>
                <tbody>
                  {data.top_products.map((t: any) => (
                    <tr key={t.sku} className="border-t border-gray-50">
                      <td className="py-1 font-mono text-gray-500">{t.sku}</td><td className="py-1 text-gray-800">{t.name || '—'}</td>
                      <td className="py-1 text-right">{t.views}</td><td className="py-1 text-right">{t.added}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
          <p className="text-[11px] text-gray-400">Counting starts from the day visitor tracking went live. Bot and preview visits are recorded separately and excluded from every number above.</p>
        </>
      )}
    </div>
  );
}
