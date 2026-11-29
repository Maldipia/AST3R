// src/components/admin/AdminToday.tsx
'use client';

import type { NavTarget } from './AdminSidebar';
import {
  type AdminOrder, type AdminProduct, orderQueue, orderPill, stockOf, LOW_STOCK, peso, timeLabel,
} from './adminData';

const PAID = ['paid', 'processing', 'shipped', 'delivered'];

export default function AdminToday({
  orders, products, reviewsPending, onGo, onOpenOrder,
}: {
  orders: AdminOrder[];
  products: AdminProduct[];
  reviewsPending: number;
  onGo: (t: NavTarget) => void;
  onOpenOrder: (o: AdminOrder) => void;
}) {
  const toVerify = orders.filter(o => orderQueue(o) === 'verify').length;
  const toShip   = orders.filter(o => orderQueue(o) === 'toship').length;
  const live     = products.filter(p => p.status === 'active');
  const soldOut  = live.filter(p => stockOf(p) <= 0);
  const low      = live.filter(p => stockOf(p) > 0 && stockOf(p) <= LOW_STOCK);
  const oneLeft  = live.filter(p => stockOf(p) === 1).length;

  const now = new Date();
  const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);
  const thisMonth = orders.filter(o => new Date(o.created_at) >= monthStart);
  const paidMonth = thisMonth.filter(o => PAID.includes(o.status));
  const sales = paidMonth.reduce((s, o) => s + Number(o.total_amount), 0);
  const cancelled = thisMonth.filter(o => o.status === 'cancelled').length;
  const running = [...soldOut, ...low.sort((a, b) => stockOf(a) - stockOf(b))].slice(0, 6);

  const hour = now.getHours();
  const greeting = hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';
  const today = now.toLocaleDateString('en-PH', { weekday: 'long', day: 'numeric', month: 'long' });

  const Todo = ({ n, title, sub, tone, tag, onClick }: { n: React.ReactNode; title: string; sub: string; tone: 'alert' | 'plain'; tag: string; onClick: () => void }) => (
    <button onClick={onClick}
      className={`text-left rounded-xl border p-[18px] flex flex-col gap-1.5 transition-shadow hover:shadow-md ${
        tone === 'alert' ? 'bg-[#FFFBF2] border-[#E9C98A]' : 'bg-white border-[#E6DED4]'
      }`}>
      <span className={`self-start text-xs font-semibold rounded-full px-2.5 py-0.5 ${tone === 'alert' ? 'bg-[#FDF1D8] text-[#7A4B00]' : 'bg-[#EEEBE6] text-[#4A4A4A]'}`}>{tag}</span>
      <span className="text-[32px] font-bold leading-tight text-brand-black">{n}</span>
      <span className="text-[15px] font-semibold text-brand-black">{title}</span>
      <span className="text-[13px] text-[#5C5C5C]">{sub} →</span>
    </button>
  );

  return (
    <div className="max-w-[1180px] space-y-6">
      <div>
        <h2 className="text-[26px] font-bold tracking-[-0.01em] text-brand-black">{greeting}</h2>
        <p className="text-sm text-[#5C5C5C] mt-1">{today} · here is what needs you today</p>
      </div>

      <section aria-label="To do" className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <Todo n={toVerify} title="Payments to verify" sub="Check the screenshot, then verify"
          tone={toVerify ? 'alert' : 'plain'} tag={toVerify ? 'Needs you' : 'All clear'} onClick={() => onGo({ tab: 'orders', sub: 'verify' })} />
        <Todo n={toShip} title="Orders to pack & ship" sub="Print slips, add tracking numbers"
          tone="plain" tag={toShip ? 'Ready' : 'All clear'} onClick={() => onGo({ tab: 'orders', sub: 'toship' })} />
        <Todo n={<>{soldOut.length} <span className="text-[15px] font-medium text-[#5C5C5C]">sold out</span></>}
          title={`${oneLeft} with only 1 left`} sub="Restock or hide sold-out pieces"
          tone={soldOut.length ? 'alert' : 'plain'} tag="Stock" onClick={() => onGo({ tab: 'products', sub: soldOut.length ? 'soldout' : 'low' })} />
        <Todo n={reviewsPending} title="Reviews to approve" sub={reviewsPending ? 'Approve or delete' : 'New reviews will show here'}
          tone={reviewsPending ? 'alert' : 'plain'} tag={reviewsPending ? 'Needs you' : 'All clear'} onClick={() => onGo({ tab: 'reviews' })} />
      </section>

      <section aria-label="This month" className="bg-white border border-[#E6DED4] rounded-xl px-6 py-5 grid grid-cols-2 lg:grid-cols-4 gap-5">
        <Kpi label="Sales this month" value={peso(sales)} sub={`${paidMonth.length} paid order${paidMonth.length === 1 ? '' : 's'}`} />
        <Kpi label="Orders this month" value={String(thisMonth.length)} sub={cancelled ? `${cancelled} cancelled` : 'none cancelled'} />
        <Kpi label="Average paid order" value={paidMonth.length ? peso(Math.round(sales / paidMonth.length)) : '—'} sub="incl. shipping" />
        <Kpi label="Products on the store" value={String(live.length)} sub={`${low.length} running low`} />
      </section>

      <div className="flex flex-wrap gap-6 items-start">
        <section className="flex-[2_1_520px] min-w-0 bg-white border border-[#E6DED4] rounded-xl overflow-hidden">
          <div className="flex justify-between items-center px-5 py-4">
            <h3 className="text-base font-semibold">Latest orders</h3>
            <button onClick={() => onGo({ tab: 'orders', sub: 'all' })} className="text-[13px] font-semibold text-brand-green hover:underline">All orders</button>
          </div>
          {orders.length === 0 ? (
            <p className="px-5 pb-6 text-sm text-[#5C5C5C]">No orders yet.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead><tr className="border-y border-[#E6DED4] bg-[#FBF8F4] text-left text-xs text-[#5C5C5C]">
                  <th className="px-5 py-2.5 font-semibold">Order</th><th className="px-4 py-2.5 font-semibold">Customer</th>
                  <th className="px-4 py-2.5 font-semibold">Total</th><th className="px-4 py-2.5 font-semibold">Status</th>
                </tr></thead>
                <tbody>
                  {orders.slice(0, 6).map(o => {
                    const pill = orderPill(o);
                    return (
                      <tr key={o.id} onClick={() => onOpenOrder(o)} className="border-b border-[#F0EAE2] last:border-0 cursor-pointer hover:bg-[#FBF8F4]">
                        <td className="px-5 py-3 font-mono text-[13px] font-semibold">{o.order_code}</td>
                        <td className="px-4 py-3">{o.customer_name}<div className="text-xs text-[#5C5C5C]">{o.order_items?.length || 0} item{(o.order_items?.length || 0) === 1 ? '' : 's'} · {timeLabel(o.created_at)}</div></td>
                        <td className="px-4 py-3 font-semibold">{peso(o.total_amount)}</td>
                        <td className="px-4 py-3"><span className={`inline-flex text-xs font-semibold rounded-full px-2.5 py-0.5 whitespace-nowrap ${pill.cls}`}>{pill.label}</span></td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>

        <section className="flex-[1_1_300px] min-w-0 bg-white border border-[#E6DED4] rounded-xl overflow-hidden">
          <div className="flex justify-between items-center px-5 py-4">
            <h3 className="text-base font-semibold">Running out</h3>
            <button onClick={() => onGo({ tab: 'products', sub: 'low' })} className="text-[13px] font-semibold text-brand-green hover:underline">All stock</button>
          </div>
          <ul className="px-5 pb-2">
            {running.length === 0 && <li className="pb-4 text-sm text-[#5C5C5C]">Everything is well stocked.</li>}
            {running.map(p => {
              const s = stockOf(p);
              return (
                <li key={p.id} className="flex justify-between gap-3 py-2.5 border-t border-[#F0EAE2]">
                  <span className="text-sm min-w-0">{p.name}<span className="block text-xs text-[#5C5C5C]">{p.sku}</span></span>
                  <span className={`self-center text-xs font-semibold rounded-full px-2.5 py-0.5 whitespace-nowrap ${s <= 0 ? 'bg-[#F9E3E3] text-[#9B2C2C]' : 'bg-[#FDF1D8] text-[#7A4B00]'}`}>
                    {s <= 0 ? 'Sold out' : `${s} left`}
                  </span>
                </li>
              );
            })}
          </ul>
        </section>
      </div>
    </div>
  );
}

function Kpi({ label, value, sub }: { label: string; value: string; sub: string }) {
  return (
    <div>
      <p className="text-[13px] text-[#5C5C5C]">{label}</p>
      <p className="text-2xl font-bold mt-1 text-brand-black">{value}</p>
      <p className="text-xs text-[#5C5C5C]">{sub}</p>
    </div>
  );
}
