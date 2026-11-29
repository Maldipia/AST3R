// src/components/admin/adminData.ts
// Shared admin types and the rules for which order goes in which queue.

export type AdminOrder = {
  id: string; order_code: string; customer_name: string;
  contact_number: string; address_full: string; email: string | null;
  total_amount: number; subtotal: number | null; shipping_fee: number | null; discount?: number | null;
  region: string | null; courier: string | null; status: string; created_at: string;
  notes?: string | null; gift_wrap?: boolean | null; gift_message?: string | null;
  payment_method_type?: string | null;
  tracking_number?: string | null; tracking_courier?: string | null;
  payments: { payment_method: string; status: string; payment_proof_url?: string | null }[];
  order_items: { sku: string; quantity: number; price: number; size?: string | null }[];
};

export type AdminProduct = {
  id: string; sku: string; name: string; price: number; compare_price: number | null;
  image_url: string; category: string; status: string;
  inventory?: { quantity: number }[];
  size_inventory?: { size: string; quantity: number }[];
};

export type OrderView = 'verify' | 'toship' | 'shipped' | 'cancelled' | 'all';

const OFFLINE = ['cod', 'cop'];
export const payMethod = (o: AdminOrder) =>
  (o.payments?.[0]?.payment_method || o.payment_method_type || '').toLowerCase();

/** The queue an order belongs to (one of the views except 'all'). */
export function orderQueue(o: AdminOrder): Exclude<OrderView, 'all'> | 'other' {
  const pay = o.payments?.[0];
  if (o.status === 'cancelled') return 'cancelled';
  if (o.status === 'shipped' || o.status === 'delivered') return 'shipped';
  if (o.status === 'paid' || o.status === 'processing') return 'toship';
  if (o.status === 'pending') {
    if (OFFLINE.includes(payMethod(o))) return 'toship';      // COD / pay at pickup: ship, collect on delivery
    if (!pay || pay.status === 'pending' || pay.status === 'rejected') return 'verify';
  }
  return 'other';
}

export function inView(o: AdminOrder, v: OrderView) {
  return v === 'all' || orderQueue(o) === v;
}

export function stockOf(p: AdminProduct) {
  const sizes = p.size_inventory || [];
  return sizes.length ? sizes.reduce((s, x) => s + x.quantity, 0) : (p.inventory?.[0]?.quantity ?? 0);
}

const SIZE_ORDER = ['XS', 'S', 'M', 'L', 'XL', 'XXL', '3XL', '4XL', '5XL', 'FREE SIZE'];
export function sortedSizes(p: AdminProduct) {
  const rank = (s: string) => {
    const n = parseInt(s, 10);
    if (!isNaN(n)) return n;
    const i = SIZE_ORDER.indexOf(s.toUpperCase());
    return i === -1 ? 999 : 100 + i;
  };
  return [...(p.size_inventory || [])].sort((a, b) => rank(a.size) - rank(b.size));
}

export const LOW_STOCK = 3;

export const peso = (n: number) =>
  '₱' + Number(n || 0).toLocaleString('en-PH', { minimumFractionDigits: 0, maximumFractionDigits: 2 });

export const STATUS_PILL: Record<string, { label: string; cls: string }> = {
  verify:    { label: 'Verify payment', cls: 'bg-[#FDF1D8] text-[#7A4B00]' },
  rejected:  { label: 'Payment rejected', cls: 'bg-[#F9E3E3] text-[#9B2C2C]' },
  toship:    { label: 'To ship', cls: 'bg-[#E3ECF7] text-[#1D4E89]' },
  cod:       { label: 'COD · to ship', cls: 'bg-[#E3ECF7] text-[#1D4E89]' },
  shipped:   { label: 'Shipped', cls: 'bg-[#EEEBE6] text-[#4A4A4A]' },
  delivered: { label: 'Delivered', cls: 'bg-[#E3F1E7] text-[#1F6B3A]' },
  cancelled: { label: 'Cancelled', cls: 'bg-[#F9E3E3] text-[#9B2C2C]' },
  other:     { label: 'Pending', cls: 'bg-[#EEEBE6] text-[#4A4A4A]' },
};

export function orderPill(o: AdminOrder) {
  const q = orderQueue(o);
  if (q === 'verify' && o.payments?.[0]?.status === 'rejected') return STATUS_PILL.rejected;
  if (q === 'toship' && o.status === 'pending') return STATUS_PILL.cod;
  if (o.status === 'delivered') return STATUS_PILL.delivered;
  return STATUS_PILL[q] || STATUS_PILL.other;
}

export function timeLabel(iso: string) {
  const d = new Date(iso);
  const now = new Date();
  const sameDay = d.toDateString() === now.toDateString();
  const y = new Date(now); y.setDate(now.getDate() - 1);
  const time = d.toLocaleTimeString('en-PH', { hour: '2-digit', minute: '2-digit', hour12: false });
  if (sameDay) return `Today ${time}`;
  if (d.toDateString() === y.toDateString()) return `Yesterday ${time}`;
  return d.toLocaleDateString('en-PH', { day: 'numeric', month: 'short', year: d.getFullYear() === now.getFullYear() ? undefined : 'numeric' });
}
