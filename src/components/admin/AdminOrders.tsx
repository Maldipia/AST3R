// src/components/admin/AdminOrders.tsx
'use client';

import { useEffect, useMemo, useState } from 'react';
import {
  type AdminOrder, type AdminProduct, type OrderView,
  inView, orderQueue, orderPill, payMethod, peso, timeLabel,
} from './adminData';

const VIEWS: { id: OrderView; label: string }[] = [
  { id: 'verify', label: 'Verify payment' },
  { id: 'toship', label: 'To ship' },
  { id: 'shipped', label: 'Shipped' },
  { id: 'cancelled', label: 'Cancelled' },
  { id: 'all', label: 'All' },
];

const COURIERS = ['J&T Express', 'LBC', 'Ninja Van', 'GrabExpress', 'JRS Express', 'LBC International', 'DHL', 'FedEx'];

export default function AdminOrders({
  orders, products, view, onViewChange, selectedId, onSelect,
  onVerify, onReject, onStatus, onTracking, onBulk, onAutoCancel, onRefresh, getProofUrl, openProof,
}: {
  orders: AdminOrder[];
  products: AdminProduct[];
  view: OrderView;
  onViewChange: (v: OrderView) => void;
  selectedId: string | null;
  onSelect: (id: string | null) => void;
  onVerify: (o: AdminOrder) => Promise<void>;
  onReject: (o: AdminOrder) => Promise<void>;
  onStatus: (o: AdminOrder, status: string) => Promise<void>;
  onTracking: (o: AdminOrder, number: string, courier: string) => Promise<void>;
  onBulk: (ids: string[], status: string) => Promise<void>;
  onAutoCancel: () => Promise<void>;
  onRefresh: () => void;
  getProofUrl: (stored: string) => Promise<string | null>;
  openProof: (stored: string) => void;
}) {
  const [q, setQ] = useState('');
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [bulkStatus, setBulkStatus] = useState('');

  const counts = useMemo(() => {
    const c: Record<OrderView, number> = { verify: 0, toship: 0, shipped: 0, cancelled: 0, all: orders.length };
    orders.forEach(o => { const k = orderQueue(o); if (k !== 'other') c[k]++; });
    return c;
  }, [orders]);

  const list = useMemo(() => {
    const s = q.trim().toLowerCase();
    return orders.filter(o => inView(o, view) && (!s ||
      o.order_code.toLowerCase().includes(s) || o.customer_name.toLowerCase().includes(s) ||
      (o.contact_number || '').replace(/\D/g, '').includes(s.replace(/\D/g, '') || '~') || (o.email || '').toLowerCase().includes(s)));
  }, [orders, view, q]);

  useEffect(() => setPicked(new Set()), [view]);

  const selected = orders.find(o => o.id === selectedId) || null;
  const bySku = useMemo(() => new Map(products.map(p => [p.sku, p])), [products]);
  const allPicked = list.length > 0 && list.every(o => picked.has(o.id));
  const compact = !!selected; // side panel open: drop secondary columns

  return (
    <div className="flex flex-col xl:flex-row gap-0 xl:gap-6 items-start">
      <section aria-label="Order list" className="flex-1 min-w-0 w-full">
        <div className="flex flex-wrap items-center gap-3 mb-4">
          <label className="relative flex-1 min-w-[220px] max-w-md">
            <span className="sr-only">Search orders</span>
            <svg className="absolute left-3 top-1/2 -translate-y-1/2" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#5C5C5C" strokeWidth="1.8" aria-hidden="true"><circle cx="11" cy="11" r="7" /><path d="M20 20l-3.5-3.5" /></svg>
            <input type="search" value={q} onChange={e => setQ(e.target.value)} placeholder="Order code, name, phone or email"
              className="w-full h-10 border border-[#D9D0C5] rounded-lg pl-10 pr-3 text-sm bg-white focus:outline-none focus:border-brand-green" />
          </label>
          <button onClick={onRefresh} className="h-10 px-4 rounded-lg border border-[#D9D0C5] bg-white text-sm font-semibold hover:border-brand-green">Refresh</button>
          <button onClick={() => { if (confirm('Cancel unpaid online orders older than 24 hours?')) onAutoCancel(); }}
            className="h-10 px-4 rounded-lg border border-[#D9D0C5] bg-white text-sm font-semibold hover:border-brand-green">
            Cancel unpaid older than 24 h
          </button>
        </div>

        <div role="tablist" aria-label="Order status" className="flex flex-wrap gap-1 border-b border-[#E6DED4] mb-4">
          {VIEWS.map(v => {
            const on = view === v.id;
            const n = counts[v.id];
            return (
              <button key={v.id} role="tab" aria-selected={on} onClick={() => onViewChange(v.id)}
                className={`min-h-[40px] px-3.5 text-sm font-semibold border-b-2 -mb-px inline-flex items-center gap-2 ${on ? 'text-brand-green border-brand-green' : 'text-[#5C5C5C] border-transparent hover:text-brand-black'}`}>
                {v.label}
                <span className={`text-xs rounded-full px-2 py-px ${v.id === 'verify' && n > 0 ? 'bg-[#FDF1D8] text-[#7A4B00]' : 'bg-[#EFE9E1] text-[#2B2B2B]'}`}>{n}</span>
              </button>
            );
          })}
        </div>

        {picked.size > 0 && (
          <div className="flex flex-wrap items-center gap-3 bg-brand-green text-brand-ivory rounded-xl px-4 py-2 mb-3 text-sm">
            <span className="font-semibold">{picked.size} selected</span>
            <label className="sr-only" htmlFor="bulk-status">Set status</label>
            <select id="bulk-status" value={bulkStatus} onChange={e => setBulkStatus(e.target.value)}
              className="h-9 rounded-lg px-2 text-sm text-brand-black bg-brand-ivory">
              <option value="">Set status…</option>
              <option value="paid">Paid</option><option value="processing">Processing</option>
              <option value="shipped">Shipped</option><option value="delivered">Delivered</option>
              <option value="cancelled">Cancelled</option>
            </select>
            <button disabled={!bulkStatus} onClick={async () => { await onBulk(Array.from(picked), bulkStatus); setPicked(new Set()); setBulkStatus(''); }}
              className="h-9 px-4 rounded-lg bg-brand-ivory text-brand-green font-semibold disabled:opacity-50">Apply</button>
            <button onClick={() => setPicked(new Set())} className="ml-auto h-9 px-3 font-semibold">Clear</button>
          </div>
        )}

        <div className="bg-white border border-[#E6DED4] rounded-xl overflow-hidden">
          {list.length === 0 ? (
            <div className="py-16 text-center text-sm text-[#5C5C5C]">
              {q ? `No orders match “${q}”.` : view === 'verify' ? 'No payments waiting. All clear.' : view === 'toship' ? 'Nothing to ship right now.' : 'No orders here yet.'}
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className={`w-full text-sm ${compact ? 'min-w-[480px]' : 'min-w-[720px]'}`}>
                <thead>
                  <tr className="border-b border-[#E6DED4] bg-[#FBF8F4] text-left text-xs text-[#5C5C5C]">
                    <th className="w-10 px-4 py-2.5"><input type="checkbox" aria-label="Select all orders in this list" checked={allPicked}
                      onChange={e => setPicked(e.target.checked ? new Set(list.map(o => o.id)) : new Set())} className="accent-[#0B2812] w-4 h-4" /></th>
                    <th className="px-3 py-2.5 font-semibold">Order</th>
                    <th className="px-3 py-2.5 font-semibold">Customer</th>
                    {!compact && <th className="px-3 py-2.5 font-semibold">Items</th>}
                    <th className="px-3 py-2.5 font-semibold">Total</th>
                    <th className="px-3 py-2.5 font-semibold">Status</th>
                    {!compact && <th className="px-3 py-2.5 font-semibold">Placed</th>}
                  </tr>
                </thead>
                <tbody>
                  {list.map(o => {
                    const pill = orderPill(o);
                    const on = o.id === selectedId;
                    const items = (o.order_items || []).reduce((s, i) => s + i.quantity, 0);
                    return (
                      <tr key={o.id} onClick={() => onSelect(o.id)}
                        className={`border-b border-[#F0EAE2] last:border-0 cursor-pointer ${on ? 'bg-[#F3F7F2] shadow-[inset_3px_0_0_#0B2812]' : 'hover:bg-[#FBF8F4]'}`}>
                        <td className="px-4 py-3" onClick={e => e.stopPropagation()}>
                          <input type="checkbox" aria-label={`Select ${o.order_code}`} checked={picked.has(o.id)} className="accent-[#0B2812] w-4 h-4"
                            onChange={e => { const n = new Set(picked); e.target.checked ? n.add(o.id) : n.delete(o.id); setPicked(n); }} />
                        </td>
                        <td className="px-3 py-3 font-mono text-[13px] font-semibold whitespace-nowrap">{o.order_code}</td>
                        <td className="px-3 py-3">{o.customer_name}<div className="text-xs text-[#5C5C5C] truncate max-w-[220px]">{o.region || o.contact_number}</div></td>
                        {!compact && <td className="px-3 py-3">{items}</td>}
                        <td className="px-3 py-3 font-semibold whitespace-nowrap">{peso(o.total_amount)}</td>
                        <td className="px-3 py-3"><span className={`inline-flex text-xs font-semibold rounded-full px-2.5 py-0.5 whitespace-nowrap ${pill.cls}`}>{pill.label}</span></td>
                        {!compact && <td className="px-3 py-3 text-[13px] text-[#5C5C5C] whitespace-nowrap">{timeLabel(o.created_at)}</td>}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
        <p className="mt-3 text-[13px] text-[#5C5C5C]">Click an order to see details. Tick orders to change their status together.</p>
      </section>

      {selected && (
        <OrderPanel key={selected.id} o={selected} bySku={bySku} onClose={() => onSelect(null)}
          onVerify={onVerify} onReject={onReject} onStatus={onStatus} onTracking={onTracking}
          getProofUrl={getProofUrl} openProof={openProof} />
      )}
    </div>
  );
}

function OrderPanel({ o, bySku, onClose, onVerify, onReject, onStatus, onTracking, getProofUrl, openProof }: {
  o: AdminOrder; bySku: Map<string, AdminProduct>; onClose: () => void;
  onVerify: (o: AdminOrder) => Promise<void>; onReject: (o: AdminOrder) => Promise<void>;
  onStatus: (o: AdminOrder, s: string) => Promise<void>;
  onTracking: (o: AdminOrder, n: string, c: string) => Promise<void>;
  getProofUrl: (stored: string) => Promise<string | null>; openProof: (stored: string) => void;
}) {
  const pay = o.payments?.[0];
  const method = payMethod(o);
  const queue = orderQueue(o);
  const needsCheck = queue === 'verify' && !!pay && method !== 'cod' && method !== 'cop';
  const [proofUrl, setProofUrl] = useState<string | null>(null);
  const [checks, setChecks] = useState([false, false, false]);
  const [busy, setBusy] = useState(false);
  const [trk, setTrk] = useState(o.tracking_number || '');
  const [courier, setCourier] = useState(o.tracking_courier || o.courier || 'J&T Express');

  useEffect(() => {
    let alive = true;
    if (pay?.payment_proof_url) getProofUrl(pay.payment_proof_url).then(u => { if (alive) setProofUrl(u); });
    return () => { alive = false; };
  }, [pay?.payment_proof_url, getProofUrl]);

  const run = async (fn: () => Promise<void>) => { setBusy(true); try { await fn(); } finally { setBusy(false); } };
  const pill = orderPill(o);
  const itemsTotal = (o.order_items || []).reduce((s, i) => s + i.quantity * Number(i.price), 0);
  const copy = (t: string) => navigator.clipboard?.writeText(t);

  return (
    <aside aria-label={`Order ${o.order_code}`}
      className="fixed inset-0 z-50 bg-white overflow-y-auto xl:static xl:z-auto xl:w-[430px] xl:flex-shrink-0 xl:border xl:border-[#E6DED4] xl:rounded-xl xl:sticky xl:top-[80px] xl:max-h-[calc(100vh-96px)]">
      <div className="p-5 sm:p-6 flex flex-col gap-5">
        <div className="flex justify-between items-start gap-3">
          <div>
            <p className="font-mono text-base font-semibold">{o.order_code}</p>
            <p className="text-[13px] text-[#5C5C5C] mt-0.5">Placed {timeLabel(o.created_at)} · {method ? method.toUpperCase() : 'payment unknown'}</p>
            <span className={`inline-flex mt-2 text-xs font-semibold rounded-full px-2.5 py-0.5 ${pill.cls}`}>{pill.label}</span>
          </div>
          <button onClick={onClose} aria-label="Close order details" className="w-10 h-10 flex items-center justify-center rounded-lg border border-[#D9D0C5] bg-white">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" /></svg>
          </button>
        </div>

        {needsCheck && (
          <div className="bg-[#FFFBF2] border border-[#E9C98A] rounded-xl p-4 flex flex-col gap-3">
            <div className="flex justify-between items-center">
              <span className="font-semibold">Check the payment</span>
              <span className={`text-xs font-semibold rounded-full px-2.5 py-0.5 ${pay?.status === 'rejected' ? 'bg-[#F9E3E3] text-[#9B2C2C]' : 'bg-[#FDF1D8] text-[#7A4B00]'}`}>
                {pay?.status === 'rejected' ? 'Rejected earlier' : 'Waiting'}
              </span>
            </div>
            <div className="flex gap-4 items-start">
              {pay?.payment_proof_url ? (
                <button onClick={() => openProof(pay.payment_proof_url!)} aria-label="Open payment screenshot full size"
                  className="w-24 h-32 flex-shrink-0 rounded-lg border border-[#E9C98A] bg-[#FDF6E7] overflow-hidden flex items-center justify-center text-[11px] font-semibold text-[#7A4B00]">
                  {proofUrl
                    ? <img src={proofUrl} alt="Payment screenshot" className="w-full h-full object-cover" />
                    : 'Loading…'}
                </button>
              ) : (
                <div className="w-24 h-32 flex-shrink-0 rounded-lg border border-dashed border-[#C9A15A] bg-[#FDF6E7] flex items-center justify-center text-center text-[11px] font-semibold text-[#7A4B00] p-2">No screenshot uploaded</div>
              )}
              <fieldset className="text-[13px] space-y-2">
                <legend className="sr-only">Payment checklist</legend>
                {[`Amount is ${peso(o.total_amount)}`, 'Sent to the AST3R account', 'Reference number not used before'].map((t, i) => (
                  <label key={t} className="flex gap-2 items-start">
                    <input type="checkbox" className="mt-0.5 accent-[#0B2812] w-4 h-4" checked={checks[i]}
                      onChange={e => setChecks(c => c.map((v, j) => j === i ? e.target.checked : v))} />
                    {t}
                  </label>
                ))}
              </fieldset>
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              <button disabled={busy} onClick={() => run(() => onVerify(o))}
                className="min-h-[40px] rounded-lg bg-brand-green text-brand-ivory text-sm font-semibold disabled:opacity-50">Verify payment</button>
              <button disabled={busy} onClick={() => { if (confirm(`Reject the payment for ${o.order_code}?`)) run(() => onReject(o)); }}
                className="min-h-[40px] rounded-lg border border-[#E8BDBD] bg-white text-[#9B2C2C] text-sm font-semibold disabled:opacity-50">Reject</button>
            </div>
            <p className="text-xs text-[#5C5C5C]">Verifying marks the order Paid and moves it to To ship.{o.email ? ' The customer gets an email.' : ''}</p>
          </div>
        )}

        <section className="flex flex-col gap-1.5">
          <h3 className="text-xs font-semibold uppercase tracking-[0.06em] text-[#5C5C5C]">Customer</h3>
          <p className="font-semibold">{o.customer_name}</p>
          <p className="text-sm">{o.contact_number}{o.email ? ` · ${o.email}` : ''}</p>
          <p className="text-sm text-[#2B2B2B]">{o.address_full}</p>
          {o.notes && <p className="text-[13px] text-[#5C5C5C]">Note: {o.notes}</p>}
          <div className="flex flex-wrap gap-2 mt-1">
            <button onClick={() => copy(`${o.customer_name}\n${o.contact_number}\n${o.address_full}`)} className="min-h-[34px] px-3 rounded-lg border border-[#D9D0C5] bg-white text-[13px] font-semibold">Copy address</button>
            {o.contact_number && <a href={`tel:${o.contact_number.replace(/[^\d+]/g, '')}`} className="min-h-[34px] px-3 inline-flex items-center rounded-lg border border-[#D9D0C5] bg-white text-[13px] font-semibold">Call</a>}
          </div>
        </section>

        <section className="flex flex-col gap-2.5">
          <h3 className="text-xs font-semibold uppercase tracking-[0.06em] text-[#5C5C5C]">Items</h3>
          {(o.order_items || []).map((it, i) => {
            const p = bySku.get(it.sku);
            return (
              <div key={i} className="flex gap-3 items-center">
                {p?.image_url
                  ? <img src={p.image_url} alt="" className="w-12 h-[60px] object-cover object-top rounded-md bg-[#EFE7DF]" />
                  : <div className="w-12 h-[60px] rounded-md bg-[#EFE7DF]" />}
                <div className="flex-1 min-w-0 text-sm">
                  <p className="truncate">{p?.name || it.sku}</p>
                  <p className="text-xs text-[#5C5C5C]">{it.sku}{it.size ? ` · ${it.size}` : ''} · ×{it.quantity}</p>
                </div>
                <span className="font-semibold text-sm">{peso(it.quantity * Number(it.price))}</span>
              </div>
            );
          })}
          <div className="border-t border-[#F0EAE2] pt-2.5 text-sm space-y-1">
            <Row l="Subtotal" r={peso(o.subtotal ?? itemsTotal)} />
            {!!o.discount && <Row l="Discount" r={`−${peso(o.discount)}`} />}
            <Row l={`Shipping${o.region ? ` · ${o.region}` : ''}${o.courier ? ` · ${o.courier}` : ''}`} r={peso(o.shipping_fee || 0)} />
            {o.gift_wrap && <Row l="Gift wrap" r="₱50" />}
            <div className="flex justify-between font-bold text-base pt-1"><span>Total</span><span>{peso(o.total_amount)}</span></div>
          </div>
        </section>

        {(queue === 'toship' || queue === 'shipped') && (
          <section className="flex flex-col gap-2">
            <h3 className="text-xs font-semibold uppercase tracking-[0.06em] text-[#5C5C5C]">Shipping</h3>
            <div className="flex gap-2">
              <label className="sr-only" htmlFor="trk-courier">Courier</label>
              <select id="trk-courier" value={courier} onChange={e => setCourier(e.target.value)} className="h-10 rounded-lg border border-[#D9D0C5] px-2 text-sm bg-white">
                {Array.from(new Set([courier, ...COURIERS])).map(c => <option key={c}>{c}</option>)}
              </select>
              <label className="sr-only" htmlFor="trk-number">Tracking number</label>
              <input id="trk-number" value={trk} onChange={e => setTrk(e.target.value)} placeholder="Tracking number"
                className="flex-1 min-w-0 h-10 rounded-lg border border-[#D9D0C5] px-3 text-sm focus:outline-none focus:border-brand-green" />
            </div>
            <button disabled={busy || !trk.trim()} onClick={() => run(() => onTracking(o, trk.trim(), courier))}
              className="min-h-[40px] rounded-lg bg-brand-green text-brand-ivory text-sm font-semibold disabled:opacity-50">
              {queue === 'shipped' ? 'Update tracking' : 'Save tracking & mark shipped'}
            </button>
          </section>
        )}

        <section className="flex flex-wrap gap-2 items-center border-t border-[#F0EAE2] pt-4">
          <a href={`/admin/print/${o.id}`} target="_blank" rel="noopener noreferrer"
            className="min-h-[38px] px-3.5 inline-flex items-center rounded-lg border border-[#D9D0C5] bg-white text-[13px] font-semibold">Print packing slip</a>
          <label className="ml-auto flex items-center gap-2 text-[13px] text-[#5C5C5C]">Status
            <select value={o.status} disabled={busy} onChange={e => run(() => onStatus(o, e.target.value))}
              className="h-[38px] rounded-lg border border-[#D9D0C5] px-2 text-[13px] bg-white text-brand-black">
              {['pending', 'paid', 'processing', 'shipped', 'delivered', 'cancelled'].map(s => <option key={s} value={s}>{s[0].toUpperCase() + s.slice(1)}</option>)}
            </select>
          </label>
        </section>
      </div>
    </aside>
  );
}

function Row({ l, r }: { l: string; r: string }) {
  return <div className="flex justify-between gap-3"><span className="text-[#5C5C5C]">{l}</span><span>{r}</span></div>;
}
