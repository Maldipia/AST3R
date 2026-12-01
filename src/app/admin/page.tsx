// src/app/admin/page.tsx
'use client';

import { useState, useEffect, useCallback, useRef, useMemo, useTransition } from 'react';
import AdminVisitors from '@/components/AdminVisitors';
import AdminSidebar, { type NavTarget, type AdminTab } from '@/components/admin/AdminSidebar';
import AdminToday from '@/components/admin/AdminToday';
import AdminOrders from '@/components/admin/AdminOrders';
import { type AdminOrder, type OrderView, orderQueue, stockOf, LOW_STOCK } from '@/components/admin/adminData';
import { markOwner } from '@/lib/analytics';
import { useRouter } from 'next/navigation';
import Image         from 'next/image';
import toast         from 'react-hot-toast';
import { supabase }  from '@/lib/supabase';
import { formatPrice, formatDate } from '@/lib/utils';

// ── Types ──────────────────────────────────────────────────────
type Tab = AdminTab;

type PaymentMethod = {
  id: string; type: string; label: string;
  account_name: string | null; account_number: string | null;
  qr_url: string | null; instructions: string | null;
  active: boolean; sort_order: number;
};

type Product = {
  id: string; sku: string; name: string; description: string;
  price: number; compare_price: number | null; currency: string;
  image_url: string; category: string; status: string; sizes: string[];
  inventory: { quantity: number }[];
  size_inventory?: { size: string; quantity: number }[];
};

type Order = AdminOrder;

// ── Admin API + private proof helpers ────────────────────────
// Admin API routes check the logged-in admin's token server-side.
async function adminFetch(url: string, init: RequestInit = {}) {
  const { data: { session } } = await supabase.auth.getSession();
  const headers = new Headers(init.headers || {});
  if (session?.access_token) headers.set('Authorization', 'Bearer ' + session.access_token);
  return fetch(url, { ...init, headers });
}

// Payment proofs are private: open them through a short-lived signed link.
// Accepts a stored path ("proof-AST-XXXX.jpg") or an older full public URL.
async function openProof(stored: string) {
  const win = window.open('', '_blank');
  const path = stored.includes('/payment-proofs/') ? decodeURIComponent(stored.split('/payment-proofs/')[1].split('?')[0]) : stored;
  const { data, error } = await supabase.storage.from('payment-proofs').createSignedUrl(path, 300);
  if (error || !data?.signedUrl) { win?.close(); toast.error('Could not open proof: ' + (error?.message || 'not found')); return; }
  if (win) win.location.href = data.signedUrl; else window.location.href = data.signedUrl;
}

const CATS  = ['Tops','Bottoms','Dresses','Blazers','Jackets','Outerwear','Sets','Shawls','Accessories','Kids'];
const SIZES = ['XS','S','M','L','XL','XXL','3XL','4XL','5XL','Free Size'];
const KIDS_SIZES = ['1yr','2yr','3yr','4yr','5yr','6yr','7yr','8yr','9yr','10yr','11yr','12yr'];
const APP   = process.env.NEXT_PUBLIC_APP_URL || 'https://www.ast3r.store';
const PAGE  = 50;

// ── Status Badge ───────────────────────────────────────────────
const STATUS_STYLES: Record<string, string> = {
  // Order status
  pending:    'bg-amber-50 text-amber-700 border border-amber-300 font-semibold',
  paid:       'bg-emerald-50 text-emerald-700 border border-emerald-300 font-semibold',
  processing: 'bg-blue-50 text-blue-700 border border-blue-300 font-semibold',
  shipped:    'bg-violet-50 text-violet-700 border border-violet-300 font-semibold',
  delivered:  'bg-green-100 text-green-800 border border-green-400 font-semibold',
  cancelled:  'bg-red-50 text-red-600 border border-red-300 font-semibold',
  // Payment status
  verified:   'bg-emerald-100 text-emerald-800 border border-emerald-400 font-semibold',
  rejected:   'bg-red-100 text-red-700 border border-red-300 font-semibold',
  // Product status
  active:     'bg-gray-900 text-white font-semibold',
  inactive:   'bg-gray-100 text-gray-500',
};

const PAYMENT_METHOD_STYLES: Record<string, string> = {
  gcash:  'bg-blue-600 text-white font-bold',
  maya:   'bg-green-600 text-white font-bold',
  bdo:    'bg-red-700 text-white font-bold',
  bpi:    'bg-red-600 text-white font-bold',
  cod:    'bg-brand-green text-white font-bold',
  cop:    'bg-orange-600 text-white font-bold',
  later:  'bg-purple-600 text-white font-bold',
  gcash_qr: 'bg-blue-600 text-white font-bold',
  unknown:'bg-gray-400 text-white font-bold',
};
function PaymentBadge({ method }: { method: string }) {
  const key = (method || 'unknown').toLowerCase().replace(/\s+/g,'_');
  const style = PAYMENT_METHOD_STYLES[key] || PAYMENT_METHOD_STYLES.unknown;
  const labels: Record<string,string> = {
    gcash:'GCash', maya:'Maya', bdo:'BDO', bpi:'BPI',
    cod:'COD', cop:'COP', later:'Pay Later', unknown:'Unknown',
  };
  const label = labels[key] || method.toUpperCase();
  return <span className={`inline-flex items-center px-2.5 py-0.5 text-[11px] rounded-sm tracking-wide ${style}`}>{label}</span>;
}
function Badge({ s }: { s: string }) {
  return <span className={`inline-flex items-center px-2.5 py-0.5 text-xs font-medium rounded-sm ${STATUS_STYLES[s] || STATUS_STYLES.pending}`}>{s}</span>;
}

// ── Payment QR Admin ────────────────────────
function PaymentQRAdmin() {
  const [qrUrl, setQrUrl] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    supabase.from('payment_settings').select('qr_image_url').eq('is_active', true).limit(1)
      .then(({ data, error }: any) => {
        if (!error && data?.[0]?.qr_image_url) setQrUrl(data[0].qr_image_url);
      });
  }, []);

  const upload = async (file: File) => {
    if (!file.type.startsWith('image/')) { toast.error('Please upload an image'); return; }
    setUploading(true);
    const t = toast.loading('Uploading QR...');
    try {
      const ext = file.name.split('.').pop()?.toLowerCase() || 'jpg';
      const fn = 'payment-qr-' + Date.now() + '.' + ext;
      const { error: upErr } = await supabase.storage.from('payment-qr').upload(fn, file, { upsert: true });
      if (upErr) throw upErr;
      const { data: { publicUrl } } = supabase.storage.from('payment-qr').getPublicUrl(fn);
      const { error: dbErr } = await supabase.from('payment_settings').update({ qr_image_url: publicUrl }).eq('is_active', true);
      if (dbErr) throw dbErr;
      setQrUrl(publicUrl);
      toast.dismiss(t);
      toast.success('Payment QR updated ✅');
    } catch (e: any) {
      toast.dismiss(t);
      toast.error(e.message || 'Upload failed');
    } finally {
      setUploading(false);
      if (inputRef.current) inputRef.current.value = '';
    }
  };

  return (
    <div className="space-y-4">
      {qrUrl ? (
        <div className="relative inline-block">
          <img src={qrUrl} alt="Payment QR" className="w-48 h-48 object-contain border border-gray-200 rounded-xl bg-white p-2" />
          <span className="absolute top-2 right-2 bg-green-500 text-white text-[10px] px-2 py-0.5 rounded-full">Live</span>
        </div>
      ) : (
        <div className="w-48 h-48 border-2 border-dashed border-gray-200 rounded-xl flex items-center justify-center text-gray-300 text-sm">
          No QR uploaded
        </div>
      )}
      <div>
        <input ref={inputRef} type="file" accept="image/*" className="hidden"
          onChange={e => { const f = e.target.files?.[0]; if (f) upload(f); }} />
        <button onClick={() => inputRef.current?.click()} disabled={uploading}
          className="bg-brand-black text-white px-5 py-2.5 text-sm rounded-lg hover:bg-brand-orange transition-colors disabled:opacity-50 flex items-center gap-2">
          {uploading ? (
            <><div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" /> Uploading...</>
          ) : (
            <>{qrUrl ? '↑ Replace QR Image' : '↑ Upload QR Image'}</>
          )}
        </button>
        <p className="text-xs text-gray-400 mt-2">JPG, PNG, WEBP · Recommended: square image</p>
      </div>
    </div>
  );
}

// ── Flash Sale Admin ─────────────────────────
function FlashSaleAdmin() {
  const [cfg, setCfg] = useState<any>({ active: false, title: 'Flash Sale', subtitle: 'Limited time offer', ends_at: '', banner_color: 'orange' });
  const [saving, setSaving] = useState(false);
  const [loaded, setLoaded] = useState(false);
  useEffect(() => {
    supabase.from('settings').select('value').eq('key','flash_sale').single()
      .then(({ data }: any) => {
        if (data?.value) setCfg({...data.value, ends_at: data.value.ends_at?.slice(0,16)||''});
        setLoaded(true);
      });
  }, []);
  const save = async () => {
    setSaving(true);
    await supabase.from('settings').upsert({
      key: 'flash_sale',
      value: {...cfg, ends_at: cfg.ends_at || null},
      updated_at: new Date().toISOString()
    });
    setSaving(false);
    toast.success('Flash sale settings saved');
  };
  if (!loaded) return <p className="text-xs text-gray-400">Loading...</p>;
  return (
    <div className="space-y-3">
      <label className="flex items-center gap-2 cursor-pointer">
        <input type="checkbox" checked={cfg.active} onChange={e => setCfg((c:any)=>({...c,active:e.target.checked}))} className="w-4 h-4 accent-[#0B2812]"/>
        <span className="text-sm font-medium text-gray-700">Banner Active</span>
        {cfg.active && <span className="text-xs bg-green-100 text-green-700 px-2 py-0.5 rounded-full">Live on homepage</span>}
      </label>
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className="block text-xs text-gray-400 mb-1 uppercase tracking-wider">Title</label>
          <input type="text" value={cfg.title} onChange={e=>setCfg((c:any)=>({...c,title:e.target.value}))}
            className="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-gray-900"/>
        </div>
        <div>
          <label className="block text-xs text-gray-400 mb-1 uppercase tracking-wider">Subtitle</label>
          <input type="text" value={cfg.subtitle} onChange={e=>setCfg((c:any)=>({...c,subtitle:e.target.value}))}
            className="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-gray-900"/>
        </div>
      </div>
      <div>
        <label className="block text-xs text-gray-400 mb-1 uppercase tracking-wider">Sale Ends At (optional)</label>
        <input type="datetime-local" value={cfg.ends_at||''} onChange={e=>setCfg((c:any)=>({...c,ends_at:e.target.value}))}
          className="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-gray-900"/>
        <p className="text-xs text-gray-400 mt-1">Leave empty to show banner without countdown</p>
      </div>
      <button onClick={save} disabled={saving}
        className="bg-brand-black text-white px-5 py-2 text-sm rounded-lg hover:bg-brand-orange transition-colors disabled:opacity-50">
        {saving ? 'Saving...' : 'Save Flash Sale Settings'}
      </button>
    </div>
  );
}

// ── Image Cell ─────────────────────────────────────────────────
function ImageCell({ p, onDone }: { p: Product; onDone: (id: string, url: string) => void }) {
  const [busy, setBusy] = useState(false);
  const ref = useRef<HTMLInputElement>(null);
  const [, tx] = useTransition();

  const upload = async (file: File) => {
    if (!file.type.startsWith('image/')) return;
    setBusy(true);
    const t = toast.loading('Uploading...');
    try {
      const ext = file.name.split('.').pop()?.toLowerCase() || 'jpg';
      const fn  = p.sku + '-' + Date.now() + '.' + ext;
      const { error } = await supabase.storage.from('product-images').upload(fn, file, { upsert: true });
      if (error) throw error;
      const { data: { publicUrl } } = supabase.storage.from('product-images').getPublicUrl(fn);
      const updRes = await adminFetch('/api/admin/update-product', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: p.id, image_url: publicUrl }),
      });
      const updJson = await updRes.json();
      if (!updRes.ok) throw new Error(updJson.error || 'Image save failed');
      toast.dismiss(t); toast.success('Image saved ✅');
      tx(() => onDone(p.id, publicUrl));
    } catch (e: any) { toast.dismiss(t); toast.error(e.message); }
    finally { setBusy(false); if (ref.current) ref.current.value = ''; }
  };

  return (
    <div className="relative w-11 h-11 cursor-pointer group/img flex-shrink-0"
      onClick={() => !busy && ref.current?.click()} title="Click to upload">
      <div className="w-11 h-11 bg-gray-100 border border-gray-200 overflow-hidden rounded-sm">
        {p.image_url
          ? <Image src={p.image_url} alt="" fill className="object-cover" sizes="44px" />
          : <div className="absolute inset-0 flex items-center justify-center text-gray-400 text-sm">+</div>
        }
        <div className="absolute inset-0 bg-brand-green/80 opacity-0 group-hover/img:opacity-100 transition-opacity flex items-center justify-center rounded-sm">
          <span className="text-white text-xs font-bold">{busy ? '...' : 'upload'}</span>
        </div>
      </div>
      <input ref={ref} type="file" accept="image/*" className="hidden"
        onChange={e => { const f = e.target.files?.[0]; if (f) upload(f); }} />
    </div>
  );
}

// ── Size Cell ───────────────────────────────────────────────────
function SizeCell({ p, onSaved }: { p: Product; onSaved: () => void }) {
  const isKids   = p.category === 'Kids';
  const sizeList = isKids ? KIDS_SIZES : SIZES;
  const [open, setOpen] = useState(false);
  const [local, setLocal] = useState<Record<string, number>>(() => {
    const m: Record<string, number> = {};
    (p.size_inventory || []).forEach(si => { m[si.size] = si.quantity; });
    return m;
  });
  const [, tx] = useTransition();

  useEffect(() => {
    const m: Record<string, number> = {};
    (p.size_inventory || []).forEach(si => { m[si.size] = si.quantity; });
    setLocal(m);
  }, [p.size_inventory]);

  const total = Object.values(local).reduce((a, b) => a + b, 0);

  const save = async (size: string, qty: number) => {
    tx(() => setLocal(prev => ({ ...prev, [size]: qty })));
    await supabase.from('size_inventory').upsert({ sku: p.sku, size, quantity: qty }, { onConflict: 'sku,size' });
    toast.success(size + ': ' + qty, { duration: 1000 });
  };

  const remove = async (size: string) => {
    tx(() => setLocal(prev => { const n = { ...prev }; delete n[size]; return n; }));
    await supabase.from('size_inventory').delete().eq('sku', p.sku).eq('size', size);
  };

  return (
    <div>
      <button onClick={() => setOpen(o => !o)}
        className="text-left w-full group/sz">
        {Object.keys(local).length > 0 ? (
          <div className="flex flex-wrap gap-1">
            {Object.entries(local).map(([s, q]) => (
              <span key={s} className={`text-[10px] px-1.5 py-0.5 border rounded-sm font-medium ${q <= 0 ? 'border-red-200 text-red-500 bg-red-50' : q <= 3 ? 'border-brand-green text-brand-green' : 'border-gray-200 text-gray-600'}`}>{s}:{q}</span>
            ))}
            <span className="text-[10px] text-gray-400 group-hover/sz:text-brand-green">{open ? '▲' : '▼'}</span>
          </div>
        ) : (
          <span className="text-xs text-brand-green underline underline-offset-2">+ sizes</span>
        )}
      </button>
      {open && (
        <div className="mt-2 border border-gray-200 bg-white p-3 space-y-2 shadow-lg rounded-sm z-10 relative">
          <p className="text-[10px] font-medium text-gray-400 uppercase tracking-wider">{p.sku}</p>
          {Object.entries(local).map(([size, qty]) => (
            <div key={size} className="flex items-center gap-2">
              <span className="text-xs font-medium w-12">{size}</span>
              <input type="number" min="0" defaultValue={qty}
                onBlur={e => { const v = parseInt(e.target.value); if (!isNaN(v) && v !== qty) save(size, v); }}
                onKeyDown={e => { if (e.key === 'Enter') { const v = parseInt((e.target as HTMLInputElement).value); if (!isNaN(v)) save(size, v); (e.target as HTMLInputElement).blur(); }}}
                className="w-16 border border-gray-200 rounded-sm px-2 py-1 text-xs focus:outline-none focus:border-brand-green" />
              <button onClick={() => remove(size)} className="text-xs text-red-400 hover:text-red-600 ml-auto">x</button>
            </div>
          ))}
          <div className="flex flex-wrap gap-1 pt-2 border-t border-gray-100">
            {sizeList.filter(s => local[s] === undefined).map(s => (
              <button key={s} onClick={() => save(s, 0)}
                className="text-[10px] px-1.5 py-0.5 border border-dashed border-gray-300 hover:border-brand-green hover:text-brand-green rounded-sm transition-colors">+{s}</button>
            ))}
          </div>
          {Object.keys(local).length > 0 && (
            <div className="flex justify-between text-xs pt-1 border-t border-gray-100">
              <span className="text-gray-400">Total</span>
              <span className={`font-bold ${total <= 0 ? 'text-red-500' : 'text-green-600'}`}>{total} units</span>
            </div>
          )}
          <button onClick={() => setOpen(false)} className="w-full text-[10px] text-gray-400 hover:text-gray-600 pt-1">Close</button>
        </div>
      )}
    </div>
  );
}

// ── Edit Modal ─────────────────────────────────────────────────
function EditModal({ p, onClose, onSaved }: { p: Product; onClose: () => void; onSaved: () => void }) {
  const [form, setForm] = useState({
    name: p.name, description: p.description || '',
    price: String(p.price), compare_price: String(p.compare_price || ''),
    category: p.category, status: p.status,
    stock: String(p.inventory?.[0]?.quantity ?? 0),
    video_url: (p as any).video_url || '',
  });
  const [sizes, setSizes] = useState<Record<string, number>>(() => {
    const m: Record<string, number> = {};
    (p.size_inventory || []).forEach(si => { m[si.size] = si.quantity; });
    return m;
  });
  const [saving, setSaving] = useState(false);
  const [imgUp, setImgUp]   = useState(false);
  const [imgPrev, setImgPrev] = useState(p.image_url || '');
  const imgRef = useRef<HTMLInputElement>(null);
  const hasSizes = Object.keys(sizes).length > 0;
  const set = (k: string, v: string) => setForm(f => ({ ...f, [k]: v }));

  const origPrice = parseFloat(form.price);
  const salePrice = parseFloat(form.compare_price);
  const validDisc = !isNaN(salePrice) && !isNaN(origPrice) && salePrice > 0 && salePrice < origPrice;
  const discPct   = validDisc ? Math.round((1 - salePrice / origPrice) * 100) : 0;

  const uploadImg = async (file: File) => {
    setImgUp(true);
    const t = toast.loading('Uploading...');
    try {
      const fn = p.sku + '-' + Date.now() + '.' + (file.name.split('.').pop() || 'jpg');
      const { error } = await supabase.storage.from('product-images').upload(fn, file, { upsert: true });
      if (error) throw error;
      const { data: { publicUrl } } = supabase.storage.from('product-images').getPublicUrl(fn);
      setImgPrev(publicUrl);
      const updRes2 = await adminFetch('/api/admin/update-product', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: p.id, image_url: publicUrl }),
      });
      const updJson2 = await updRes2.json();
      if (!updRes2.ok) throw new Error(updJson2.error || 'Image save failed');
      toast.dismiss(t); toast.success('Image saved ✅');
    } catch (e: any) { toast.dismiss(t); toast.error(e.message); }
    finally { setImgUp(false); }
  };

  const save = async () => {
    if (!form.name.trim()) { toast.error('Name required'); return; }
    const price = parseFloat(form.price);
    if (isNaN(price)) { toast.error('Invalid price'); return; }
    setSaving(true);
    const t = toast.loading('Saving...');
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) throw new Error('Session expired');
      const saleP = parseFloat(form.compare_price) || null;
      const { data, error } = await supabase.from('products').update({
        name: form.name.trim(), description: form.description.trim(),
        price, compare_price: saleP && saleP < price ? saleP : null,
        category: form.category, status: form.status,
      }).eq('id', p.id).select();
      if (error) throw error;
      if (!data?.length) throw new Error('No rows updated - check admin permissions');
      if (!hasSizes) {
        const qty = parseInt(form.stock) || 0;
        await supabase.from('inventory').update({ quantity: qty }).eq('sku', p.sku);
      }
      for (const [sz, qty] of Object.entries(sizes)) {
        await supabase.from('size_inventory').upsert({ sku: p.sku, size: sz, quantity: qty }, { onConflict: 'sku,size' });
      }
      const removed = (p.size_inventory || []).map(si => si.size).filter(s => sizes[s] === undefined);
      for (const sz of removed) await supabase.from('size_inventory').delete().eq('sku', p.sku).eq('size', sz);
      toast.dismiss(t); toast.success(p.sku + ' saved!');
      onSaved(); onClose();
    } catch (e: any) { toast.dismiss(t); toast.error(e.message || 'Save failed'); }
    finally { setSaving(false); }
  };

  return (
    <div className="fixed inset-0 bg-black/60 z-50 flex items-end sm:items-center justify-center p-0 sm:p-6" onClick={onClose}>
      <div className="bg-white w-full sm:max-w-lg max-h-[95vh] flex flex-col rounded-t-2xl sm:rounded-none shadow-2xl" onClick={e => e.stopPropagation()}>
        <div className="flex items-center justify-between px-5 py-4 border-b border-gray-100">
          <div>
            <h2 className="font-semibold text-gray-900">Edit Product</h2>
            <p className="text-xs text-gray-400 font-mono">{p.sku}</p>
          </div>
          <button onClick={onClose} className="w-8 h-8 flex items-center justify-center rounded-full hover:bg-gray-100 text-gray-400 hover:text-gray-600 transition-colors">x</button>
        </div>

        <div className="overflow-y-auto flex-1 p-5 space-y-4">
          {/* Image */}
          <div className="flex items-center gap-4">
            <div className="w-36 h-44 bg-gray-100 border border-gray-200 overflow-hidden relative flex-shrink-0 rounded-sm">
              {imgPrev ? <Image src={imgPrev} alt="" fill className="object-cover" sizes="144px" /> : <div className="absolute inset-0 flex items-center justify-center text-gray-400 text-2xl">+</div>}
              {imgUp && <div className="absolute inset-0 bg-black/40 flex items-center justify-center"><div className="w-5 h-5 border-2 border-white border-t-transparent rounded-full animate-spin" /></div>}
            </div>
            <div className="flex-1">
              <button onClick={() => imgRef.current?.click()} disabled={imgUp}
                className="w-full border-2 border-dashed border-brand-green text-brand-green py-2.5 text-sm font-medium hover:bg-[#FFFBF2] transition-colors rounded-sm disabled:opacity-50">
                {imgUp ? 'Uploading...' : imgPrev ? 'Change Photo' : 'Upload Photo'}
              </button>
              <input ref={imgRef} type="file" accept="image/*" className="hidden"
                onChange={e => { const f = e.target.files?.[0]; if (f) uploadImg(f); }} />
              <p className="text-xs text-gray-400 mt-1.5">JPG, PNG, WEBP - max 10MB</p>
            </div>
          </div>

          {/* Name */}
          <div>
            <label className="block text-xs font-medium text-gray-500 mb-1.5 uppercase tracking-wider">Product Name *</label>
            <input value={form.name} onChange={e => set('name', e.target.value)}
              className="w-full border border-gray-200 rounded-sm px-3 py-2.5 text-sm focus:outline-none focus:border-gray-900 focus:ring-1 focus:ring-gray-900 transition-all" />
          </div>

          {/* Price row */}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-gray-500 mb-1.5 uppercase tracking-wider">Original Price (PHP) *</label>
              <input type="number" value={form.price} min="0" step="0.01"
                onChange={e => set('price', e.target.value)}
                className="w-full border border-gray-200 rounded-sm px-3 py-2.5 text-sm focus:outline-none focus:border-gray-900 transition-all" />
            </div>
            <div>
              <label className="block text-xs font-medium text-red-400 mb-1.5 uppercase tracking-wider">Sale Price (optional)</label>
              <input type="number" value={form.compare_price} min="0" step="0.01" placeholder="lower = on sale"
                onChange={e => set('compare_price', e.target.value)}
                className="w-full border border-gray-200 rounded-sm px-3 py-2.5 text-sm focus:outline-none focus:border-red-400 transition-all" />
            </div>
          </div>

          {validDisc && (
            <div className="bg-red-50 border border-red-100 rounded-sm px-4 py-2.5 flex items-center gap-3">
              <span className="text-xs text-gray-400 line-through">PHP {origPrice.toLocaleString()}</span>
              <span className="text-sm font-bold text-red-600">PHP {salePrice.toLocaleString()}</span>
              <span className="ml-auto text-xs font-bold text-white bg-red-500 px-2 py-0.5 rounded-sm">-{discPct}% OFF</span>
            </div>
          )}

          {/* Category + Status */}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-gray-500 mb-1.5 uppercase tracking-wider">Category</label>
              <select value={form.category} onChange={e => set('category', e.target.value)}
                className="w-full border border-gray-200 rounded-sm px-3 py-2.5 text-sm focus:outline-none focus:border-gray-900 transition-all bg-white">
                {CATS.map(c => <option key={c}>{c}</option>)}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-gray-500 mb-1.5 uppercase tracking-wider">Status</label>
              <div className="grid grid-cols-2 gap-1.5">
                {['active','inactive'].map(s => (
                  <button key={s} onClick={() => set('status', s)}
                    className={`py-2.5 text-xs font-medium rounded-sm border transition-all ${
                      form.status === s
                        ? (s === 'active' ? 'bg-gray-900 text-white border-gray-900' : 'bg-red-500 text-white border-red-500')
                        : 'border-gray-200 text-gray-500 hover:border-gray-400'
                    }`}>
                    {s === 'active' ? 'Active' : 'Off'}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Description */}
          <div>
            <label className="block text-xs font-medium text-gray-500 mb-1.5 uppercase tracking-wider">Description</label>
            <textarea value={form.description} onChange={e => set('description', e.target.value)}
              rows={2} className="w-full border border-gray-200 rounded-sm px-3 py-2.5 text-sm focus:outline-none focus:border-gray-900 transition-all resize-none" />
          </div>

          <div>
            <label className="block text-xs font-medium text-gray-500 mb-1.5 uppercase tracking-wider">Video URL (YouTube or direct .mp4)</label>
            <input type="text" value={(form as any).video_url || ''} onChange={e => set('video_url' as any, e.target.value)}
              placeholder="https://youtube.com/watch?v=... or https://example.com/video.mp4"
              className="w-full border border-gray-200 rounded-sm px-3 py-2.5 text-sm focus:outline-none focus:border-gray-900 transition-all" />
            <p className="text-xs text-gray-400 mt-1">Optional — shows a video player on the product page</p>
          </div>

          {/* Sizes */}
          <div>
            <label className="block text-xs font-medium text-gray-500 mb-1.5 uppercase tracking-wider">Sizes & Stock per Size</label>
            {(() => { const isKidsModal = form.category === 'Kids'; const sizeListModal = isKidsModal ? KIDS_SIZES : SIZES; return (
            <div className="flex flex-wrap gap-1.5 mb-3">
              {sizeListModal.map(sz => (
                <button key={sz} onClick={() => setSizes(prev => { const n = {...prev}; if (n[sz] !== undefined) delete n[sz]; else n[sz] = 0; return n; })}
                  className={`text-xs px-3 py-1.5 rounded-sm border transition-all font-medium ${sizes[sz] !== undefined ? 'border-brand-green bg-brand-green text-brand-ivory' : 'border-gray-200 text-gray-500 hover:border-gray-400'}`}>
                  {sz}
                </button>
              ))}
            </div>); })()}
            {Object.keys(sizes).length > 0 ? (
              <div className="border border-gray-200 rounded-sm divide-y divide-gray-100">
                {Object.entries(sizes).map(([sz, qty]) => (
                  <div key={sz} className="flex items-center gap-3 px-4 py-2.5">
                    <span className="text-sm font-medium w-16">{sz}</span>
                    <input type="number" min="0" value={qty}
                      onChange={e => setSizes(prev => ({ ...prev, [sz]: parseInt(e.target.value) || 0 }))}
                      className="w-24 border border-gray-200 rounded-sm px-3 py-1.5 text-sm focus:outline-none focus:border-brand-green" />
                    <span className="text-xs text-gray-400">units</span>
                    <button onClick={() => setSizes(prev => { const n = {...prev}; delete n[sz]; return n; })}
                      className="ml-auto text-xs text-red-400 hover:text-red-600">Remove</button>
                  </div>
                ))}
                <div className="flex justify-between px-4 py-2.5 bg-gray-50 text-xs">
                  <span className="text-gray-400">Total stock</span>
                  <span className="font-bold">{Object.values(sizes).reduce((a,b)=>a+b,0)} units</span>
                </div>
              </div>
            ) : (
              <div>
                <label className="block text-xs font-medium text-gray-500 mb-1.5 mt-2 uppercase tracking-wider">Plain Stock (no sizes)</label>
                <input type="number" min="0" value={form.stock} onChange={e => set('stock', e.target.value)}
                  className="w-32 border border-gray-200 rounded-sm px-3 py-2 text-sm focus:outline-none focus:border-gray-900 transition-all" />
              </div>
            )}
          </div>
        </div>

        <div className="flex gap-2 px-5 py-4 border-t border-gray-100 bg-gray-50 rounded-b-2xl sm:rounded-none">
          <button onClick={onClose} className="flex-1 border border-gray-200 text-gray-600 py-3 text-sm font-medium hover:bg-gray-100 transition-colors rounded-sm">Cancel</button>
          <button onClick={save} disabled={saving} className="flex-[2] bg-gray-900 text-white py-3 text-sm font-medium hover:bg-gray-700 transition-colors rounded-sm disabled:opacity-50">
            {saving ? 'Saving...' : 'Save Changes'}
          </button>
        </div>
      </div>
    </div>
  );
}

// ── CSV Modal ───────────────────────────────────────────────────
function CSVModal({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const [rows, setRows] = useState<any[]>([]);
  const [busy, setBusy] = useState(false);
  const [fname, setFname] = useState('');
  const ref = useRef<HTMLInputElement>(null);

  const parse = (text: string) => {
    const lines = text.trim().split(/\r?\n/);
    const hdrs  = lines[0].split(',').map(h => h.trim().replace(/^"|"$/g,'').toLowerCase());
    const parsed = lines.slice(1).filter(l => l.trim()).map((line, idx) => {
      const vals: string[] = [];
      let cur = '', inQ = false;
      for (const ch of line) {
        if (ch === '"') { inQ = !inQ; } else if (ch === ',' && !inQ) { vals.push(cur.trim()); cur = ''; } else { cur += ch; }
      }
      vals.push(cur.trim());
      const row: any = { _ln: idx + 2 };
      hdrs.forEach((h, i) => { row[h] = (vals[i] || '').replace(/^"|"$/g,'').trim(); });
      return row;
    }).filter(r => r.sku || r.name);
    setRows(parsed);
    toast.success('Parsed ' + parsed.length + ' rows');
  };

  const importAll = async () => {
    setBusy(true);
    const t = toast.loading('Importing ' + rows.length + '...');
    let ok = 0, fail = 0;
    for (const r of rows) {
      try {
        const sku = (r.sku || '').trim().toUpperCase();
        if (!sku) { fail++; continue; }
        const szes = r.sizes ? r.sizes.split('/').map((s: string) => s.trim()).filter(Boolean) : [];
        const { error } = await supabase.from('products').upsert({
          sku, name: r.name, description: r.description || '',
          price: parseFloat(r.price) || 0, currency: 'PHP',
          image_url: r.image_url || '', category: r.category || 'Tops',
          status: 'active', sizes: szes,
        }, { onConflict: 'sku' });
        if (error) { fail++; continue; }
        await supabase.from('inventory').upsert({ sku, quantity: parseInt(r.stock) || 0 }, { onConflict: 'sku' });
        await supabase.from('qr_links').upsert({ sku, qr_url: APP + '/p/' + sku, scans: 0 }, { onConflict: 'sku' });
        ok++;
      } catch { fail++; }
    }
    toast.dismiss(t);
    toast.success(ok + ' imported' + (fail ? ', ' + fail + ' failed' : ''));
    setBusy(false); onDone(); onClose();
  };

  const dlTemplate = () => {
    const csv = 'sku,name,description,price,stock,image_url,category,sizes\nAST-TOP-007,Sample Product,Description,1500,20,,Tops,S/M/L/XL';
    const a = document.createElement('a');
    a.href = 'data:text/csv;charset=utf-8,' + encodeURIComponent(csv);
    a.download = 'ast3r-template.csv'; a.click();
  };

  return (
    <div className="fixed inset-0 bg-black/60 z-50 flex items-center justify-center p-4" onClick={onClose}>
      <div className="bg-white w-full max-w-2xl max-h-[80vh] flex flex-col rounded-lg shadow-2xl" onClick={e => e.stopPropagation()}>
        <div className="flex items-center justify-between px-6 py-4 border-b border-gray-100">
          <h2 className="font-semibold text-gray-900">CSV Import</h2>
          <button onClick={onClose} className="w-8 h-8 flex items-center justify-center rounded-full hover:bg-gray-100 text-gray-400">x</button>
        </div>
        <div className="p-6 overflow-y-auto flex-1 space-y-4">
          <div className="bg-gray-50 rounded-lg p-4 flex items-center justify-between">
            <div>
              <p className="text-xs font-medium text-gray-700 mb-1">Required columns:</p>
              <p className="font-mono text-xs text-gray-500">sku, name, price, stock, category, sizes (S/M/L)</p>
            </div>
            <button onClick={dlTemplate} className="text-xs border border-gray-300 px-3 py-2 rounded-sm hover:border-gray-500 transition-colors whitespace-nowrap">Download Template</button>
          </div>
          <div className="border-2 border-dashed border-gray-200 rounded-lg p-8 text-center cursor-pointer hover:border-brand-green transition-colors"
            onClick={() => ref.current?.click()}
            onDrop={e => { e.preventDefault(); const f = e.dataTransfer.files[0]; if(f){setFname(f.name);const r=new FileReader();r.onload=ev=>parse(ev.target?.result as string);r.readAsText(f);}}}
            onDragOver={e => e.preventDefault()}>
            <input ref={ref} type="file" accept=".csv" className="hidden"
              onChange={e => { const f=e.target.files?.[0];if(f){setFname(f.name);const r=new FileReader();r.onload=ev=>parse(ev.target?.result as string);r.readAsText(f);e.target.value='';}}} />
            {fname ? <><p className="text-2xl mb-2">CSV</p><p className="font-medium text-sm text-gray-700">{fname}</p><p className="text-gray-400 text-xs mt-1">{rows.length} rows parsed</p></> : <><p className="text-3xl mb-3 text-gray-300">+</p><p className="text-gray-500 text-sm">Click or drag CSV here</p></>}
          </div>
          {rows.length > 0 && (
            <div className="overflow-x-auto border border-gray-200 rounded-lg">
              <table className="w-full text-xs">
                <thead className="bg-gray-50"><tr>{['SKU','Name','Price','Stock','Cat','Sizes'].map(h=>(
                  <th key={h} className="text-left px-3 py-2 text-gray-500 font-medium uppercase tracking-wider">{h}</th>
                ))}</tr></thead>
                <tbody className="divide-y divide-gray-100">
                  {rows.slice(0,10).map((r,i)=>(
                    <tr key={i} className={!r.sku||!r.name?'bg-red-50':''}>
                      <td className="px-3 py-2 font-mono">{r.sku||<span className="text-red-500">!</span>}</td>
                      <td className="px-3 py-2">{r.name||<span className="text-red-500">!</span>}</td>
                      <td className="px-3 py-2">P{r.price}</td>
                      <td className="px-3 py-2">{r.stock||0}</td>
                      <td className="px-3 py-2">{r.category||'Tops'}</td>
                      <td className="px-3 py-2">{r.sizes||'-'}</td>
                    </tr>
                  ))}
                  {rows.length>10&&<tr><td colSpan={6} className="px-3 py-2 text-gray-400 text-center italic">...{rows.length-10} more</td></tr>}
                </tbody>
              </table>
            </div>
          )}
        </div>
        <div className="flex gap-3 px-6 py-4 border-t border-gray-100">
          <button onClick={onClose} className="flex-1 border border-gray-200 text-gray-600 py-2.5 text-sm rounded-sm hover:bg-gray-50 transition-colors">Cancel</button>
          <button onClick={importAll} disabled={rows.length===0||busy}
            className="flex-[2] bg-gray-900 text-white py-2.5 text-sm rounded-sm font-medium hover:bg-gray-700 transition-colors disabled:opacity-50">
            {busy ? 'Importing...' : 'Import ' + rows.length + ' Products'}
          </button>
        </div>
      </div>
    </div>
  );
}

// ── Quick Add ───────────────────────────────────────────────────
function QuickAdd({ onAdded }: { onAdded: () => void }) {
  const init = { sku:'', name:'', price:'', stock:'0', category:'Tops', sizes: [] as string[] };
  const [form, setForm]   = useState(init);
  const [saving, setSaving] = useState(false);
  const toggle = (s: string) => setForm(f => ({ ...f, sizes: f.sizes.includes(s) ? f.sizes.filter(x=>x!==s) : [...f.sizes,s] }));
  const submit = async () => {
    if (!form.sku||!form.name||!form.price) { toast.error('SKU, Name and Price required'); return; }
    setSaving(true);
    try {
      const sku = form.sku.trim().toUpperCase();
      const { error } = await supabase.from('products').insert({ sku, name:form.name.trim(), price:parseFloat(form.price), currency:'PHP', category:form.category, status:'active', description:'', image_url:'', sizes:form.sizes });
      if (error) throw error;
      await supabase.from('inventory').insert({ sku, quantity:parseInt(form.stock)||0 });
      await supabase.from('qr_links').insert({ sku, qr_url:APP+'/p/'+sku, scans:0 });
      toast.success(sku + ' added!');
      setForm(init); onAdded();
    } catch(e:any) { toast.error(e.message); }
    finally { setSaving(false); }
  };
  return (
    <div className="bg-white border border-gray-200 rounded-lg p-5">
      <p className="text-xs font-semibold text-gray-500 uppercase tracking-wider mb-4">Quick Add Product</p>
      <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5 mb-3">
        {[
          { placeholder:'SKU *', value:form.sku, onChange:(v:string)=>setForm({...form,sku:v.toUpperCase()}), extra:'font-mono' },
          { placeholder:'Product Name *', value:form.name, onChange:(v:string)=>setForm({...form,name:v}), span:'col-span-2' },
          { placeholder:'Price *', value:form.price, onChange:(v:string)=>setForm({...form,price:v}), type:'number' },
        ].map((f, i) => (
          <input key={i} type={(f as any).type||'text'} placeholder={f.placeholder} value={f.value}
            onChange={e => f.onChange(e.target.value)}
            className={`border border-gray-200 rounded-sm px-3 py-2.5 text-sm focus:outline-none focus:border-gray-900 transition-all ${(f as any).extra||''} ${(f as any).span||''}`} />
        ))}
        <select value={form.category} onChange={e => setForm({...form,category:e.target.value})}
          className="border border-gray-200 rounded-sm px-3 py-2.5 text-sm focus:outline-none focus:border-gray-900 transition-all bg-white">
          {CATS.map(c=><option key={c}>{c}</option>)}
        </select>
      </div>
      <div className="flex items-center gap-3 mb-3">
        <span className="text-xs text-gray-400 whitespace-nowrap">Sizes:</span>
        <div className="flex flex-wrap gap-1">
          {(form.category === 'Kids' ? KIDS_SIZES : SIZES).map(s=>(
            <button key={s} onClick={()=>toggle(s)}
              className={`text-xs px-2 py-1 rounded-sm border transition-all ${form.sizes.includes(s)?'border-brand-green bg-brand-green text-brand-ivory':'border-gray-200 hover:border-gray-400'}`}>{s}</button>
          ))}
        </div>
        <input placeholder="Stock" type="number" value={form.stock} onChange={e=>setForm({...form,stock:e.target.value})}
          className="border border-gray-200 rounded-sm px-3 py-2 text-sm w-20 ml-auto focus:outline-none focus:border-gray-900" />
      </div>
      <button onClick={submit} disabled={saving}
        className="bg-brand-green text-white text-xs font-semibold tracking-wider uppercase px-6 py-2.5 rounded-sm hover:bg-brand-orange-light transition-colors disabled:opacity-50">
        {saving ? 'Adding...' : '+ Add Product'}
      </button>
    </div>
  );
}

// ── Promo Form ──────────────────────────────────────────────────
function PromoForm({ onSaved }: { onSaved: () => void }) {
  const [form, setForm] = useState({ code:'', type:'percent', value:'', min_order:'0', max_uses:'' });
  const [busy, setBusy] = useState(false);
  const f = (k:string,v:string) => setForm(p=>({...p,[k]:v}));
  const save = async () => {
    if (!form.code||!form.value) { toast.error('Code and value required'); return; }
    setBusy(true);
    const { error } = await supabase.from('promo_codes').insert({ code:form.code.trim().toUpperCase(), type:form.type, value:parseFloat(form.value), min_order:parseFloat(form.min_order)||0, max_uses:form.max_uses?parseInt(form.max_uses):null, active:true });
    if (error) { toast.error(error.message.includes('duplicate')?'Code already exists':error.message); setBusy(false); return; }
    toast.success('Promo created!'); setForm({ code:'', type:'percent', value:'', min_order:'0', max_uses:'' }); setBusy(false); onSaved();
  };
  return (
    <div className="space-y-3">
      <input value={form.code} onChange={e=>f('code',e.target.value.toUpperCase())} placeholder="CODE *" className="w-full border border-gray-200 rounded-sm px-3 py-2 text-sm font-mono focus:outline-none focus:border-gray-900" />
      <div className="grid grid-cols-2 gap-2">
        <select value={form.type} onChange={e=>f('type',e.target.value)} className="border border-gray-200 rounded-sm px-3 py-2 text-xs bg-white focus:outline-none">
          <option value="percent">% Discount</option><option value="fixed">Fixed Off</option><option value="free_shipping">Free Shipping</option>
        </select>
        <input type="number" value={form.value} onChange={e=>f('value',e.target.value)} placeholder={form.type==='percent'?'10':'100'} disabled={form.type==='free_shipping'} className="border border-gray-200 rounded-sm px-3 py-2 text-sm focus:outline-none focus:border-gray-900 disabled:opacity-50" />
      </div>
      <div className="grid grid-cols-2 gap-2">
        <input type="number" value={form.min_order} onChange={e=>f('min_order',e.target.value)} placeholder="Min order (P)" className="border border-gray-200 rounded-sm px-3 py-2 text-sm focus:outline-none focus:border-gray-900" />
        <input type="number" value={form.max_uses} onChange={e=>f('max_uses',e.target.value)} placeholder="Max uses" className="border border-gray-200 rounded-sm px-3 py-2 text-sm focus:outline-none focus:border-gray-900" />
      </div>
      <button onClick={save} disabled={busy} className="w-full bg-gray-900 text-white py-2.5 text-xs font-semibold rounded-sm hover:bg-gray-700 transition-colors disabled:opacity-50">
        {busy ? 'Creating...' : '+ Create Promo Code'}
      </button>
    </div>
  );
}



// ── Payment Manager (Luntian-style layout) ────────────────────
const PM_ICONS: Record<string, string> = { gcash:'💚', maya:'💜', bdo:'🏦', bpi:'🏦', cod:'💵', cop:'🏪', later:'🕐' };
const NO_QR_TYPES = ['cod','cop','later'];

function PaymentManager({
  methods, uploading, onUpload, onUpdate, onReload,
}: {
  methods: PaymentMethod[];
  uploading: string | null;
  onUpload: (pm: PaymentMethod, file: File) => void;
  onUpdate: (pm: PaymentMethod, updates: Partial<PaymentMethod>) => void;
  onReload: () => void;
}) {
  const [selected, setSelected] = useState<PaymentMethod | null>(null);
  const [localForm, setLocalForm] = useState<Partial<PaymentMethod>>({});
  const [saving, setSaving] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  // Sync form when selection changes
  useEffect(() => {
    if (selected) setLocalForm({
      label:          selected.label,
      account_name:   selected.account_name || '',
      account_number: selected.account_number || '',
      instructions:   selected.instructions || '',
      active:         selected.active,
    });
  }, [selected?.id]);

  const canHaveQR = selected && !NO_QR_TYPES.includes(selected.type);
  const hasQR     = selected?.qr_url;

  const save = async () => {
    if (!selected) return;
    setSaving(true);
    await onUpdate(selected, localForm);
    setSaving(false);
    toast.success('Saved!');
    onReload();
  };

  // Keep selected in sync with methods list after reload
  useEffect(() => {
    if (selected) {
      const refreshed = methods.find(m => m.id === selected.id);
      if (refreshed) setSelected(refreshed);
    }
  }, [methods]);

  return (
    <div className="bg-white border border-gray-200 rounded-xl overflow-hidden shadow-sm">
      <div className="px-5 py-4 border-b border-gray-100 flex items-center justify-between">
        <div>
          <h3 className="font-semibold text-gray-900">Payment Methods</h3>
          <p className="text-xs text-gray-400 mt-0.5">QR codes and payment details shown to customers at checkout</p>
        </div>
      </div>

      <div className="flex min-h-[500px]">
        {/* Left: method list */}
        <div className="w-60 border-r border-gray-100 flex-shrink-0">
          {methods.map(m => (
            <button key={m.id} onClick={() => setSelected(m)}
              className={`w-full flex items-start gap-3 px-4 py-4 border-b border-gray-50 text-left transition-all hover:bg-gray-50 ${selected?.id === m.id ? 'bg-[#FFFBF2] border-l-2 border-l-orange-500' : ''}`}>
              <span className="text-xl flex-shrink-0 mt-0.5">{PM_ICONS[m.type] || '💳'}</span>
              <div className="flex-1 min-w-0">
                <p className={`text-sm font-semibold ${selected?.id === m.id ? 'text-brand-green' : 'text-gray-900'}`}>{m.label}</p>
                {m.account_number && <p className="text-xs text-gray-400 truncate mt-0.5">{m.account_number}</p>}
                {m.qr_url && <p className="text-xs text-green-500 mt-0.5 font-medium">QR uploaded</p>}
                {!m.qr_url && !NO_QR_TYPES.includes(m.type) && <p className="text-xs text-brand-green mt-0.5">No QR yet</p>}
              </div>
              <div className={`w-2 h-2 rounded-full mt-1.5 flex-shrink-0 ${m.active ? 'bg-green-400' : 'bg-gray-300'}`} />
            </button>
          ))}
        </div>

        {/* Right: edit panel */}
        {selected ? (
          <div className="flex-1 flex flex-col">
            {/* Header */}
            <div className="flex items-center justify-between px-6 py-4 border-b border-gray-100">
              <div className="flex items-center gap-3">
                <span className="text-2xl">{PM_ICONS[selected.type] || '💳'}</span>
                <div>
                  <p className="font-semibold text-gray-900">{selected.label}</p>
                  <p className="text-xs text-gray-400">Payment method settings</p>
                </div>
              </div>
              <div className="flex items-center gap-4">
                <label className="flex items-center gap-2 text-xs text-gray-500">
                  Show at checkout
                  <button onClick={() => setLocalForm(f => ({ ...f, active: !f.active }))}
                    className={`relative w-10 h-5 rounded-full transition-colors ${localForm.active ? 'bg-green-500' : 'bg-gray-300'}`}>
                    <span className={`absolute top-0.5 w-4 h-4 bg-white rounded-full shadow transition-transform ${localForm.active ? 'translate-x-5' : 'translate-x-0.5'}`} />
                  </button>
                </label>
                <label className="flex items-center gap-2 text-xs text-gray-500">
                  Active
                  <button onClick={() => setLocalForm(f => ({ ...f, active: !f.active }))}
                    className={`relative w-10 h-5 rounded-full transition-colors ${localForm.active ? 'bg-green-500' : 'bg-gray-300'}`}>
                    <span className={`absolute top-0.5 w-4 h-4 bg-white rounded-full shadow transition-transform ${localForm.active ? 'translate-x-5' : 'translate-x-0.5'}`} />
                  </button>
                </label>
                <button onClick={save} disabled={saving}
                  className="bg-gray-900 text-white px-5 py-2 text-sm font-medium rounded-lg hover:bg-gray-700 transition-colors disabled:opacity-50">
                  {saving ? 'Saving...' : 'Save'}
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-6">
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                {/* Left: QR code */}
                {canHaveQR && (
                  <div>
                    <p className="text-xs font-semibold text-gray-500 uppercase tracking-wider mb-3">QR Code</p>
                    <div className="border-2 border-dashed border-gray-200 rounded-xl p-4 text-center relative">
                      {hasQR ? (
                        <div>
                          <img src={selected.qr_url!} alt="QR" className="mx-auto w-44 h-44 object-contain rounded-lg" />
                          {uploading === selected.id && (
                            <div className="absolute inset-0 bg-white/80 flex items-center justify-center rounded-xl">
                              <div className="w-8 h-8 border-2 border-brand-green border-t-transparent rounded-full animate-spin" />
                            </div>
                          )}
                        </div>
                      ) : (
                        <div className="h-44 flex flex-col items-center justify-center text-gray-300">
                          <span className="text-5xl mb-3">{PM_ICONS[selected.type]}</span>
                          <p className="text-xs text-gray-400">No QR uploaded yet</p>
                        </div>
                      )}
                    </div>
                    <button
                      onClick={() => fileRef.current?.click()}
                      disabled={uploading === selected.id}
                      className="mt-3 w-full border-2 border-dashed border-green-300 text-green-600 py-3 text-sm font-medium rounded-xl hover:bg-green-50 transition-colors disabled:opacity-50 flex items-center justify-center gap-2">
                      <span>⬆️</span>
                      {hasQR ? 'Replace QR Image' : 'Upload QR Image'}
                    </button>
                    <p className="text-center text-xs text-gray-400 mt-1">JPG, PNG · Max 5MB</p>

                    {/* Paste URL option */}
                    <div className="mt-3">
                      <p className="text-xs text-gray-400 mb-1.5">Or paste image URL</p>
                      <div className="flex gap-2">
                        <input placeholder="https://..." id="qr-url-paste"
                          className="flex-1 border border-gray-200 rounded-lg px-3 py-2 text-xs focus:outline-none focus:border-gray-400" />
                        <button onClick={async () => {
                          const url = (document.getElementById('qr-url-paste') as HTMLInputElement).value.trim();
                          if (!url) return;
                          await onUpdate(selected, { qr_url: url });
                          toast.success('QR URL saved!');
                          onReload();
                        }} className="bg-gray-800 text-white text-xs px-3 py-2 rounded-lg hover:bg-gray-600 transition-colors">Save</button>
                      </div>
                    </div>

                    <input ref={fileRef} type="file" accept="image/*" className="hidden"
                      onChange={e => { const f = e.target.files?.[0]; if (f) { onUpload(selected, f); } e.target.value = ''; }} />
                  </div>
                )}

                {/* Right: Account details */}
                <div>
                  <p className="text-xs font-semibold text-gray-500 uppercase tracking-wider mb-3">Account Details</p>
                  <div className="space-y-3">
                    <div>
                      <label className="text-xs text-gray-500 block mb-1">Display Label</label>
                      <input value={localForm.label || ''} onChange={e => setLocalForm(f => ({ ...f, label: e.target.value }))}
                        className="w-full border border-gray-200 rounded-lg px-3 py-2.5 text-sm focus:outline-none focus:border-gray-400" />
                    </div>
                    {!NO_QR_TYPES.includes(selected.type) && (
                      <>
                        <div>
                          <label className="text-xs text-gray-500 block mb-1">Account Name</label>
                          <input value={localForm.account_name || ''} onChange={e => setLocalForm(f => ({ ...f, account_name: e.target.value }))}
                            placeholder="AST3R Fashion"
                            className="w-full border border-gray-200 rounded-lg px-3 py-2.5 text-sm focus:outline-none focus:border-gray-400" />
                        </div>
                        <div>
                          <label className="text-xs text-gray-500 block mb-1">Account Number / Mobile Number</label>
                          <input value={localForm.account_number || ''} onChange={e => setLocalForm(f => ({ ...f, account_number: e.target.value }))}
                            placeholder="09XX XXX XXXX"
                            className="w-full border border-gray-200 rounded-lg px-3 py-2.5 text-sm font-mono focus:outline-none focus:border-gray-400" />
                        </div>
                      </>
                    )}
                    <div>
                      <label className="text-xs text-gray-500 block mb-1">Payment Instructions</label>
                      <textarea value={localForm.instructions || ''} onChange={e => setLocalForm(f => ({ ...f, instructions: e.target.value }))}
                        rows={3} placeholder="Instructions shown to customers..."
                        className="w-full border border-gray-200 rounded-lg px-3 py-2.5 text-sm resize-none focus:outline-none focus:border-gray-400" />
                    </div>
                  </div>
                </div>
              </div>

              {/* Customer preview */}
              <div className="mt-6 border border-blue-100 bg-blue-50 rounded-xl p-4">
                <p className="text-xs font-semibold text-blue-600 mb-3">👁️ Customer Preview — How this appears at checkout</p>
                <div className="bg-white rounded-xl p-4 flex items-center gap-4 shadow-sm">
                  {selected.qr_url ? (
                    <img src={selected.qr_url} alt="QR" className="w-16 h-16 object-contain rounded-lg border border-gray-100" />
                  ) : (
                    <div className="w-16 h-16 bg-gray-100 rounded-lg flex items-center justify-center text-2xl">{PM_ICONS[selected.type]}</div>
                  )}
                  <div>
                    <p className="font-semibold text-gray-900">{localForm.label || selected.label}</p>
                    {localForm.account_name && <p className="text-sm text-gray-500">{localForm.account_name}</p>}
                    {localForm.account_number && <p className="text-sm font-bold text-brand-green">{localForm.account_number}</p>}
                    {localForm.instructions && <p className="text-xs text-gray-400 mt-0.5">{localForm.instructions}</p>}
                  </div>
                </div>
              </div>
            </div>
          </div>
        ) : (
          <div className="flex-1 flex items-center justify-center text-center p-12">
            <div>
              <p className="text-4xl mb-4">👈</p>
              <p className="text-gray-500 font-medium">Select a payment method to edit</p>
              <p className="text-xs text-gray-400 mt-1">Upload QR codes, update account details, toggle visibility</p>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

// ── Main Admin ─────────────────────────────────────────────────
export default function AdminPage() {
  const router = useRouter();
  const [, tx] = useTransition();
  const [tab,        setTab]        = useState<Tab>('dashboard');
  const [user,       setUser]       = useState<any>(null);
  const [products,   setProducts]   = useState<Product[]>([]);
  const [orders,       setOrders]       = useState<Order[]>([]);
  const [promos,       setPromos]       = useState<any[]>([]);
  const [reviews,      setReviews]      = useState<any[]>([]);
  const [analytics,    setAnalytics]    = useState<any>(null);
  const [flashSale,    setFlashSale]    = useState<any>(null);
  const [orderSearch,  setOrderSearch]  = useState('');
  const [orderStatus,  setOrderStatus]  = useState('all');
  const [selectedOrders, setSelectedOrders] = useState<Set<string>>(new Set());
  const [bulkStatus,   setBulkStatus]   = useState('');
  const [loading,    setLoading]    = useState(true);
  const [search,     setSearch]     = useState('');
  const [page,       setPage]       = useState(0);
  const [editing,    setEditing]    = useState<Product | null>(null);
  const [showCSV,    setShowCSV]    = useState(false);
  const [qrSku,      setQrSku]      = useState('');
  const [qrProd,     setQrProd]     = useState<Product | null>(null);
  const [genZip,     setGenZip]     = useState(false);
  const [activeCategory, setActiveCategory] = useState('All');
  const [bulkSale, setBulkSale] = useState(false);
  const [bulkCat,  setBulkCat]  = useState('');
  const [bulkPct,  setBulkPct]  = useState('');
  const [bulkBusy, setBulkBusy] = useState(false);
  const [editPrices, setEditPrices] = useState<Record<string,string>>({});
  const [editStocks, setEditStocks] = useState<Record<string,string>>({});
  const [stats, setStats] = useState({ orders:0, revenue:0, pending:0, products:0, lowStock:0 });
  const [sideOpen, setSideOpen] = useState(false);
  const [payMethods, setPayMethods] = useState<PaymentMethod[]>([]);
  const [pmUploading, setPmUploading] = useState<string | null>(null);
  const [sub, setSub] = useState<string | undefined>(undefined);
  const [orderView, setOrderView] = useState<OrderView>('verify');
  const [selectedOrderId, setSelectedOrderId] = useState<string | null>(null);
  const [stockFilter, setStockFilter] = useState<'any' | 'low' | 'soldout'>('any');


  useEffect(() => {
    markOwner(); // never count the owner's own browsing
    supabase.auth.getUser().then(async ({ data: { user } }) => {
      if (!user) { router.push('/admin/login'); return; }
      const { data: admin } = await supabase.from('admin_profiles').select('role').eq('id', user.id).single();
      if (!admin) { await supabase.auth.signOut(); router.push('/admin/login'); return; }
      setUser(user); loadAll();
    });
  }, []);

  // All load functions defined before useCallback that references them
  const filteredOrders = orders.filter(o => {
    const matchSearch = !orderSearch || 
      o.order_code.toLowerCase().includes(orderSearch.toLowerCase()) ||
      o.customer_name.toLowerCase().includes(orderSearch.toLowerCase()) ||
      (o.contact_number || '').includes(orderSearch);
    const matchStatus = orderStatus === 'all' || o.status === orderStatus;
    return matchSearch && matchStatus;
  });

  const bulkUpdateOrders = async () => {
    if (!bulkStatus || selectedOrders.size === 0) return;
    const ids = Array.from(selectedOrders);
    for (const id of ids) {
      await supabase.from('orders').update({ status: bulkStatus }).eq('id', id);
    }
    toast.success(`Updated ${ids.length} orders to "${bulkStatus}"`);
    setSelectedOrders(new Set());
    setBulkStatus('');
    loadOrders();
  };

  const autoCancelOrders = async () => {
    const { data } = await supabase.rpc('auto_cancel_unpaid_orders');
    toast.success(`Auto-cancelled ${data || 0} unpaid GCash orders older than 24h`);
    loadOrders();
  };

  const loadProducts = async () => {
    const { data } = await supabase.from('products').select('*, inventory(quantity), size_inventory(size,quantity)').order('created_at', { ascending: false });
    if (data) {
      setProducts(data as Product[]);
      const low = data.filter(p => (p.inventory?.[0]?.quantity??0) <= 3 && (p.inventory?.[0]?.quantity??0) > 0).length;
      setStats(s => ({ ...s, products: data.length, lowStock: low }));
    }
  };

  const loadOrders = async () => {
    const { data } = await supabase.from('orders').select('*, payments(payment_method,status,payment_proof_url), order_items(sku,quantity,price,size)').order('created_at', { ascending: false }).limit(200);
    if (data) {
      setOrders(data as Order[]);
      setStats(s => ({ ...s, orders:data.length, revenue:data.reduce((sum,o)=>sum+Number(o.total_amount),0), pending:data.filter(o=>o.status==='pending').length }));
    }
  };

  const loadPromos = async () => {
    const { data } = await supabase.from('promo_codes').select('*').order('created_at', { ascending: false });
    if (data) setPromos(data);
  };

  const loadReviews = async () => {
    const { data } = await supabase.from('reviews').select('*, products(name)').order('created_at', { ascending: false });
    if (data) setReviews(data);
  };

  const loadAnalytics = async () => {
    const { data: ords } = await supabase.from('orders').select('total_amount, status, created_at, region');
    if (!ords) return;
    const revenue  = ords.reduce((s,o) => s+Number(o.total_amount), 0);
    const byStatus = ords.reduce((m:any,o) => { m[o.status]=(m[o.status]||0)+1; return m; }, {});
    const byRegion = ords.reduce((m:any,o) => { if(o.region)m[o.region]=(m[o.region]||0)+1; return m; }, {});
    const byDay: Record<string,number> = {};
    ords.forEach(o => { const d=o.created_at?.slice(0,10)||''; if(d) byDay[d]=(byDay[d]||0)+Number(o.total_amount); });
    // Best sellers from order_items
    const { data: items } = await supabase
      .from('order_items').select('sku, quantity, price');
    const sellerMap: Record<string,{sku:string,qty:number,rev:number}> = {};
    (items||[]).forEach((i:any) => {
      if (!sellerMap[i.sku]) sellerMap[i.sku] = {sku:i.sku,qty:0,rev:0};
      sellerMap[i.sku].qty += i.quantity;
      sellerMap[i.sku].rev += i.quantity * Number(i.price);
    });
    const bestSellers = Object.values(sellerMap).sort((a,b)=>b.qty-a.qty).slice(0,5);

    // Revenue by period
    const now = new Date();
    const last30 = new Date(now.getTime() - 30*24*60*60*1000).toISOString().slice(0,10);
    const last7  = new Date(now.getTime() - 7*24*60*60*1000).toISOString().slice(0,10);
    const rev30  = ords.filter(o=>o.created_at?.slice(0,10)>=last30).reduce((s,o)=>s+Number(o.total_amount),0);
    const rev7   = ords.filter(o=>o.created_at?.slice(0,10)>=last7).reduce((s,o)=>s+Number(o.total_amount),0);

    setAnalytics({ revenue, byStatus, byRegion, byDay, total:ords.length, bestSellers, rev30, rev7 });
  };

  const loadPayMethods = async () => {
    const { data } = await supabase.from('payment_qr_codes').select('*').order('sort_order');
    if (data) setPayMethods(data as PaymentMethod[]);
  };

  const applyBulkSale = async () => {
    if (!bulkCat || !bulkPct) { toast.error('Select category and discount %'); return; }
    const pct = parseFloat(bulkPct);
    if (isNaN(pct) || pct <= 0 || pct >= 100) { toast.error('Enter a valid discount % (1-99)'); return; }
    setBulkBusy(true);
    const targets = products.filter(p => bulkCat === 'All' || p.category === bulkCat);
    let count = 0;
    for (const p of targets) {
      const salePrice = Math.round(p.price * (1 - pct / 100));
      const res = await adminFetch('/api/admin/update-product', { method:'PATCH', headers:{'Content-Type':'application/json'}, body: JSON.stringify({ sku: p.sku, compare_price: salePrice }) });
      if (res.ok) count++;
    }
    if (count < targets.length) toast.error(`${targets.length - count} products could not be updated`);
    toast.success(`Applied ${pct}% off to ${count} products`);
    setBulkBusy(false);
    setBulkSale(false);
    setBulkPct('');
    loadProducts();
  };

  const clearBulkSale = async () => {
    if (!bulkCat) { toast.error('Select a category first'); return; }
    setBulkBusy(true);
    const targets = products.filter(p => bulkCat === 'All' || p.category === bulkCat);
    for (const p of targets) {
      await adminFetch('/api/admin/update-product', { method:'PATCH', headers:{'Content-Type':'application/json'}, body: JSON.stringify({ sku: p.sku, compare_price: null }) });
    }
    toast.success(`Cleared sale prices for ${targets.length} products`);
    setBulkBusy(false);
    loadProducts();
  };

  const loadAll = useCallback(async () => {
    setLoading(true);
    await Promise.all([loadProducts(), loadOrders(), loadPromos(), loadReviews(), loadAnalytics(), loadPayMethods()]);
    setLoading(false);
  }, []);

  const uploadPayQR = async (pm: PaymentMethod, file: File) => {
    setPmUploading(pm.id);
    const t = toast.loading('Uploading QR...');
    try {
      const fn  = 'qr-' + pm.type + '-' + Date.now() + '.png';
      const { error } = await supabase.storage.from('payment-qr').upload(fn, file, { upsert: true });
      if (error) throw error;
      const { data: { publicUrl } } = supabase.storage.from('payment-qr').getPublicUrl(fn);
      await supabase.from('payment_qr_codes').update({ qr_url: publicUrl }).eq('id', pm.id);
      toast.dismiss(t); toast.success(pm.label + ' QR uploaded!');
      loadPayMethods();
    } catch (e: any) { toast.dismiss(t); toast.error(e.message); }
    finally { setPmUploading(null); }
  };

  const updatePayMethod = async (pm: PaymentMethod, updates: Partial<PaymentMethod>) => {
    await supabase.from('payment_qr_codes').update(updates).eq('id', pm.id);
    loadPayMethods();
  };

  // Filtered & paginated products
  const filtered = useMemo(() => {
    const q = search.toLowerCase();
    return products.filter(p => {
      const matchSearch = !q || p.sku.toLowerCase().includes(q) || p.name.toLowerCase().includes(q) || p.category.toLowerCase().includes(q);
      const matchCat    = activeCategory === 'All' || p.category === activeCategory;
      const st = stockOf(p as any);
      const matchStock  = stockFilter === 'any' || (stockFilter === 'soldout' ? st <= 0 : st > 0 && st <= LOW_STOCK);
      return matchSearch && matchCat && matchStock;
    });
  }, [products, search, activeCategory, stockFilter]);
  const totalPages = Math.ceil(filtered.length / PAGE);
  const paginated  = filtered.slice(page * PAGE, (page+1) * PAGE);
  useEffect(() => setPage(0), [search, activeCategory, stockFilter]);

  // Mutations
  const savePrice = async (p: Product) => {
    const val = parseFloat(editPrices[p.id]);
    if (isNaN(val)) return;
    tx(() => { setProducts(prev => prev.map(x => x.id===p.id?{...x,price:val}:x)); setEditPrices(prev=>{const n={...prev};delete n[p.id];return n;}); });
    toast.success('Price saved', {duration:1200});
    await supabase.from('products').update({ price:val }).eq('id', p.id);
  };

  const saveSale = async (p: Product, saleId: string) => {
    const val = parseFloat(editPrices[saleId]) || null;
    if (val && val >= p.price) { toast.error('Sale must be lower than price'); return; }
    tx(() => { setProducts(prev => prev.map(x => x.id===p.id?{...x,compare_price:val}:x)); setEditPrices(prev=>{const n={...prev};delete n[saleId];return n;}); });
    toast.success('Sale price saved', {duration:1200});
    await supabase.from('products').update({ compare_price:val }).eq('id', p.id);
  };

  const saveStock = async (p: Product) => {
    const val = parseInt(editStocks[p.sku]);
    if (isNaN(val)) return;
    tx(() => { setProducts(prev => prev.map(x => x.sku===p.sku?{...x,inventory:[{quantity:val}]}:x)); setEditStocks(prev=>{const n={...prev};delete n[p.sku];return n;}); });
    toast.success('Stock saved', {duration:1200});
    await supabase.from('inventory').update({ quantity:val }).eq('sku', p.sku);
  };

  const toggleStatus = async (p: Product) => {
    const next = p.status==='active'?'inactive':'active';
    tx(() => setProducts(prev => prev.map(x => x.id===p.id?{...x,status:next}:x)));
    toast.success(p.sku + ': ' + next, {duration:1200});
    await supabase.from('products').update({ status:next }).eq('id', p.id);
  };

  const deleteProd = async (p: Product) => {
    if (!confirm('Delete ' + p.sku + ' - ' + p.name + '?\n\nThis cannot be undone.')) return;
    tx(() => setProducts(prev => prev.filter(x => x.id!==p.id)));
    toast.success(p.sku + ' deleted', {duration:1500});
    supabase.from('products').delete().eq('id', p.id);
  };

  const imgUploaded = (id: string, url: string) => tx(() => setProducts(prev => prev.map(p => p.id===id?{...p,image_url:url}:p)));

  const updateOrder = async (id: string, status: string) => {
    await supabase.from('orders').update({ status }).eq('id', id);
    if (['paid','shipped','cancelled'].includes(status)) {
      const ord = orders.find(o => o.id===id);
      if (ord?.email) adminFetch('/api/send-email', { method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({ type:'status_update', order_code:ord.order_code, status }) }).catch(()=>{});
    }
    toast.success('Order: ' + status, {duration:1500}); loadOrders();
  };

  const verifyPayment = async (o: Order) => {
    const { error: e1 } = await supabase.from('payments').update({ status:'verified' }).eq('order_id', o.id);
    const { error: e2 } = await supabase.from('orders').update({ status:'paid' }).eq('id', o.id);
    if (e1 || e2) { toast.error('Could not verify: ' + (e1 || e2)!.message); return; }
    if (o.email) adminFetch('/api/send-email', { method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({ type:'status_update', order_code:o.order_code, status:'paid' }) }).catch(()=>{});
    toast.success(o.order_code + ' verified — moved to To ship'); await loadOrders();
  };

  const rejectPayment = async (o: Order) => {
    const { error } = await supabase.from('payments').update({ status:'rejected' }).eq('order_id', o.id);
    if (error) { toast.error(error.message); return; }
    toast.success('Payment rejected for ' + o.order_code); await loadOrders();
  };

  const saveTracking = async (o: Order, number: string, courier: string) => {
    const { error } = await supabase.from('orders').update({ tracking_number: number, tracking_courier: courier, status: 'shipped' }).eq('id', o.id);
    if (error) { toast.error(error.message); return; }
    if (o.email) adminFetch('/api/send-email', { method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({ type:'status_update', order_code:o.order_code, status:'shipped', tracking_number:number }) }).catch(()=>{});
    toast.success(o.order_code + ' marked shipped'); await loadOrders();
  };

  const bulkSetStatus = async (ids: string[], status: string) => {
    for (const id of ids) await supabase.from('orders').update({ status }).eq('id', id);
    toast.success(`Updated ${ids.length} order${ids.length === 1 ? '' : 's'} to ${status}`);
    await loadOrders();
  };

  const proofSignedUrl = useCallback(async (stored: string) => {
    const path = stored.includes('/payment-proofs/') ? decodeURIComponent(stored.split('/payment-proofs/')[1].split('?')[0]) : stored;
    const { data } = await supabase.storage.from('payment-proofs').createSignedUrl(path, 300);
    return data?.signedUrl || null;
  }, []);

  // ── Navigation ─────────────────────────────────────────────
  const counts = useMemo(() => {
    const live = products.filter(p => p.status === 'active');
    return {
      toVerify: orders.filter(o => orderQueue(o) === 'verify').length,
      toShip:   orders.filter(o => orderQueue(o) === 'toship').length,
      products: products.length,
      lowStock: live.filter(p => { const s = stockOf(p as any); return s > 0 && s <= LOW_STOCK; }).length,
      soldOut:  live.filter(p => stockOf(p as any) <= 0).length,
      promos:   promos.filter((x: any) => x.active).length,
      reviewsPending: reviews.filter((r: any) => !r.verified).length,
    };
  }, [orders, products, promos, reviews]);

  const scrollToId = (id: string) => setTimeout(() => document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 60);

  const navigate = (t: NavTarget) => {
    setTab(t.tab); setSub(t.sub); setSideOpen(false);
    if (t.tab === 'orders') { setOrderView((t.sub as OrderView) || 'all'); }
    if (t.tab === 'products') {
      if (t.sub === 'all')      { setStockFilter('any'); setSearch(''); setActiveCategory('All'); }
      if (t.sub === 'low')      { setStockFilter('low'); setActiveCategory('All'); }
      if (t.sub === 'soldout')  { setStockFilter('soldout'); setActiveCategory('All'); }
      if (t.sub === 'add')      scrollToId('quick-add');
      if (t.sub === 'import')   setShowCSV(true);
      if (t.sub === 'bulksale') setBulkSale(true);
    }
    if (t.tab === 'settings' && t.sub) scrollToId('settings-' + t.sub);
    if (t.tab !== 'settings' && !(t.tab === 'products' && t.sub === 'add')) window.scrollTo({ top: 0 });
  };

  const TITLES: Record<Tab, string> = {
    dashboard: 'Today', orders: 'Orders', products: 'Products', analytics: 'Sales & visitors',
    promos: 'Promo codes', reviews: 'Reviews', qr: 'QR codes', settings: 'Store settings',
  };

  const searchQR = async () => {
    const { data } = await supabase.from('products').select('*, inventory(quantity)').eq('sku', qrSku.trim().toUpperCase()).single();
    setQrProd(data as Product || null);
    if (!data) toast.error('SKU not found');
  };

  const bulkQR = async () => {
    setGenZip(true);
    const t = toast.loading('Generating ZIP...');
    try {
      const JSZip = (await import('jszip')).default;
      const zip   = new JSZip();
      for (const p of products) {
        const url   = APP + '/p/' + p.sku;
        const qrUrl = 'https://api.qrserver.com/v1/create-qr-code/?size=600x600&data=' + encodeURIComponent(url) + '&bgcolor=FFFFFF&color=000000&margin=20&format=png';
        const blob  = await (await fetch(qrUrl)).blob();
        zip.file(p.sku + '.png', blob);
      }
      const content = await zip.generateAsync({ type:'blob' });
      const a = document.createElement('a'); a.href=URL.createObjectURL(content); a.download='ast3r-qr-codes.zip'; a.click();
      toast.dismiss(t); toast.success(products.length + ' QR codes downloaded!');
    } catch(e:any) { toast.dismiss(t); toast.error(e.message); }
    finally { setGenZip(false); }
  };

  const signOut = async () => { await supabase.auth.signOut(); router.push('/admin/login'); };


  if (loading) return (
    <div className="min-h-screen bg-[#F6F2ED] flex items-center justify-center">
      <div className="text-center">
        <Image src="/brand/ast3r-symbol.png" alt="AST3R" width={56} height={52} className="mx-auto h-12 w-auto animate-pulse" />
        <p className="text-[#5C5C5C] text-sm mt-3">Loading admin…</p>
      </div>
    </div>
  );

  const current: NavTarget = { tab, sub };

  return (
    <div className="min-h-screen bg-[#F6F2ED] text-brand-black flex font-sans">
      {/* Modals */}
      {editing   && <EditModal p={editing} onClose={() => setEditing(null)} onSaved={loadProducts} />}
      {showCSV   && <CSVModal onClose={() => setShowCSV(false)} onDone={loadProducts} />}

      {/* ── SIDEBAR (desktop) ──────────────────────────────────── */}
      <aside className="hidden lg:block w-[248px] flex-shrink-0 fixed top-0 left-0 h-screen z-40 border-r border-[#E6DED4]">
        <AdminSidebar current={current} counts={counts} email={user?.email} onNavigate={navigate} onSignOut={signOut} />
      </aside>

      {/* ── SIDEBAR (mobile) ───────────────────────────────────── */}
      {sideOpen && (
        <div className="fixed inset-0 z-50 lg:hidden">
          <div className="absolute inset-0 bg-black/40" onClick={() => setSideOpen(false)} />
          <aside className="absolute left-0 top-0 h-full w-[280px] max-w-[85vw] shadow-xl">
            <AdminSidebar current={current} counts={counts} email={user?.email} onNavigate={navigate} onSignOut={signOut} />
          </aside>
        </div>
      )}

      {/* ── MAIN ──────────────────────────────────────────────── */}
      <div className="flex-1 lg:ml-[248px] flex flex-col min-h-screen min-w-0">

        {/* Top bar */}
        <header className="bg-[#FBF8F4] border-b border-[#E6DED4] px-3 lg:px-7 h-16 flex items-center gap-3 sticky top-0 z-30">
          <button className="lg:hidden w-11 h-11 flex items-center justify-center text-brand-black" onClick={() => setSideOpen(true)} aria-label="Open menu">
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><path d="M4 7h16M4 12h16M4 17h16" /></svg>
          </button>
          <h1 className="text-lg lg:text-xl font-bold flex-1 truncate">{TITLES[tab]}</h1>
          <a href="/" target="_blank" rel="noopener noreferrer"
            className="hidden sm:inline-flex h-10 items-center px-4 rounded-lg border border-[#D9D0C5] bg-white text-sm font-semibold hover:border-brand-green">
            View store
          </a>
          <button onClick={() => navigate({ tab: 'products', sub: 'add' })}
            className="h-10 px-4 rounded-lg bg-brand-green text-brand-ivory text-sm font-semibold hover:bg-brand-orange-light whitespace-nowrap">
            + Add product
          </button>
        </header>

        {/* Content */}
        <main className="flex-1 p-4 lg:p-7">

          {/* ══ DASHBOARD ════════════════════════════════════════ */}
          {tab === 'dashboard' && (
            <AdminToday orders={orders} products={products as any} reviewsPending={counts.reviewsPending}
              onGo={navigate}
              onOpenOrder={o => { navigate({ tab: 'orders', sub: 'all' }); setSelectedOrderId(o.id); }} />
          )}

          {/* ══ PRODUCTS ══════════════════════════════════════════ */}
          {tab === 'products' && (
            <div className="space-y-0 max-w-screen-xl">
              {/* Sticky toolbar */}
              <div className="sticky top-16 z-20 bg-[#F6F2ED] pb-3 pt-1 space-y-3">
                {/* Row 1: Search + buttons */}
                <div className="flex flex-wrap gap-3 items-center">
                  <div className="relative flex-1 min-w-48 max-w-sm">
                    <span className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 text-sm">🔍</span>
                    <input type="text" placeholder="Search SKU, name..."
                      value={search} onChange={e => setSearch(e.target.value)}
                      className="w-full border border-gray-200 rounded-lg pl-9 pr-8 py-2.5 text-sm focus:outline-none focus:border-gray-400 bg-white shadow-sm" />
                    {search && <button onClick={() => setSearch('')} className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600 text-xs">✕</button>}
                  </div>
                  <label className="flex items-center gap-2 text-[13px] text-[#5C5C5C]">Stock
                    <select value={stockFilter} onChange={e => setStockFilter(e.target.value as any)}
                      className="h-10 border border-[#D9D0C5] rounded-lg px-2 text-sm bg-white text-brand-black">
                      <option value="any">Any</option><option value="low">Running low (3 or fewer)</option><option value="soldout">Sold out</option>
                    </select>
                  </label>
                  <div className="flex gap-2 ml-auto">
                    <button onClick={loadProducts} className="border border-gray-200 rounded-lg px-4 py-2.5 text-sm bg-white hover:bg-gray-50 transition-colors shadow-sm">↻</button>
                    <button onClick={() => setShowCSV(true)} className="border border-gray-800 rounded-lg px-4 py-2.5 text-sm bg-white hover:bg-gray-900 hover:text-white transition-colors shadow-sm">CSV</button>
                  <button onClick={() => setBulkSale(v => !v)} className={`border rounded-lg px-4 py-2.5 text-sm transition-colors shadow-sm ${bulkSale ? 'bg-brand-green text-white border-brand-green' : 'border-brand-green text-brand-green hover:bg-[#FFFBF2]'}`}>🏷️ Bulk Sale</button>
                  </div>
                </div>
                {/* Row 2: Category tabs */}
                <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 scrollbar-none">
                  {['All', ...CATS].map(cat => {
                    const count = cat === 'All' ? products.length : products.filter(p => p.category === cat).length;
                    const isActive = (cat === 'All' && !search && activeCategory === 'All') || activeCategory === cat;
                    return (
                      <button key={cat} onClick={() => setActiveCategory(cat)}
                        className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap transition-all flex-shrink-0 ${
                          isActive
                            ? 'bg-brand-green text-brand-ivory shadow-sm'
                            : 'bg-white border border-gray-200 text-gray-500 hover:border-gray-400 hover:text-gray-700'
                        }`}>
                        {cat}
                        <span className={`text-[10px] px-1.5 py-0.5 rounded-full font-bold ${isActive ? 'bg-white/20 text-white' : 'bg-gray-100 text-gray-400'}`}>{count}</span>
                      </button>
                    );
                  })}
                </div>
                {(search || activeCategory !== 'All' || stockFilter !== 'any') && (
                  <div className="flex items-center gap-2">
                    <p className="text-xs text-gray-400">{filtered.length} product{filtered.length!==1?'s':''}</p>
                    {(search || activeCategory !== 'All') && (
                      <button onClick={() => { setSearch(''); setActiveCategory('All'); setStockFilter('any'); }} className="text-xs font-semibold text-brand-green underline">Clear filters</button>
                    )}
                  </div>
                )}
              </div>
              <div className="h-2" />

              {/* Bulk Sale Panel */}
              {bulkSale && (
                <div className="bg-[#FFFBF2] border border-brand-green rounded-xl p-5 mb-4">
                  <h3 className="font-semibold text-[#7A4B00] mb-3">🏷️ Bulk Sale Pricing</h3>
                  <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 items-end">
                    <div>
                      <label className="text-xs text-gray-500 uppercase tracking-wider block mb-1">Category</label>
                      <select value={bulkCat} onChange={e => setBulkCat(e.target.value)}
                        className="w-full border border-gray-200 rounded-lg px-3 py-2.5 text-sm bg-white focus:outline-none focus:border-brand-green">
                        <option value="">Select category</option>
                        <option value="All">All Products</option>
                        {CATS.map(c => <option key={c} value={c}>{c}</option>)}
                      </select>
                    </div>
                    <div>
                      <label className="text-xs text-gray-500 uppercase tracking-wider block mb-1">Discount %</label>
                      <input type="number" min="1" max="99" value={bulkPct}
                        onChange={e => setBulkPct(e.target.value)}
                        placeholder="e.g. 20"
                        className="w-full border border-gray-200 rounded-lg px-3 py-2.5 text-sm focus:outline-none focus:border-brand-green" />
                    </div>
                    <div>
                      <p className="text-xs text-gray-400 mb-1">Preview</p>
                      <p className="text-sm text-gray-700 font-medium">
                        {bulkCat && bulkPct ? `${products.filter(p => bulkCat === 'All' || p.category === bulkCat).length} products → -${bulkPct}% off` : '—'}
                      </p>
                    </div>
                    <div className="flex gap-2">
                      <button onClick={applyBulkSale} disabled={bulkBusy || !bulkCat || !bulkPct}
                        className="flex-1 bg-brand-green text-white py-2.5 text-sm font-semibold rounded-lg hover:bg-brand-orange-light disabled:opacity-50">
                        {bulkBusy ? 'Applying...' : 'Apply Sale'}
                      </button>
                      <button onClick={clearBulkSale} disabled={bulkBusy || !bulkCat}
                        className="flex-1 border border-gray-300 text-gray-600 py-2.5 text-sm rounded-lg hover:bg-gray-50 disabled:opacity-50">
                        Clear
                      </button>
                    </div>
                  </div>
                  <p className="text-xs text-brand-green mt-3">⚠️ This will overwrite existing sale prices for the selected category.</p>
                </div>
              )}

              {/* Table */}
              <div className="bg-white border border-gray-200 rounded-xl overflow-hidden shadow-sm">
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead className="bg-[#FBF8F4] border-b border-[#E6DED4]">
                      <tr>
                        {['','Product','Sizes','Price','Sale','Stock','On store',''].map((h,i) => (
                          <th key={i} className="text-left px-3 py-2.5 text-xs font-semibold text-[#5C5C5C] whitespace-nowrap">{h}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-50">
                      {paginated.length === 0 ? (
                        <tr><td colSpan={8} className="text-center py-16 text-[#5C5C5C]">
                          {search ? 'No results for "' + search + '"' : 'No products yet'}
                        </td></tr>
                      ) : paginated.map(p => {
                        const stock    = p.inventory?.[0]?.quantity ?? 0;
                        const sizeTot  = (p.size_inventory||[]).reduce((s,si)=>s+si.quantity,0);
                        const dispStock = (p.size_inventory||[]).length > 0 ? sizeTot : stock;
                        const priceEdit = editPrices[p.id] !== undefined;
                        const saleId    = 'sale-' + p.id;
                        const saleEdit  = editPrices[saleId] !== undefined;
                        const stockEdit = editStocks[p.sku] !== undefined;

                        return (
                          <tr key={p.id} className="hover:bg-gray-50/50 transition-colors group cursor-pointer" onClick={() => setEditing(p)}>
                            <td className="px-3 py-3" onClick={e=>e.stopPropagation()}><ImageCell p={p} onDone={imgUploaded} /></td>
                            <td className="px-3 py-3 min-w-[180px]">
                              <p className="font-semibold text-brand-black">{p.name}</p>
                              <p className="text-xs text-[#5C5C5C]">{p.sku} · {p.category}</p>
                            </td>
                            <td className="px-3 py-3 min-w-[140px]" onClick={e=>e.stopPropagation()}>
                              <SizeCell p={p} onSaved={loadProducts} />
                            </td>
                            <td className="px-3 py-3" onClick={e=>e.stopPropagation()}>
                              {priceEdit ? (
                                <div className="flex gap-1">
                                  <input type="number" autoFocus min="0" step="0.01" value={editPrices[p.id]}
                                    onChange={e=>setEditPrices(prev=>({...prev,[p.id]:e.target.value}))}
                                    onKeyDown={e=>{if(e.key==='Enter')savePrice(p);if(e.key==='Escape')setEditPrices(prev=>{const n={...prev};delete n[p.id];return n;});}}
                                    className="w-24 border border-brand-green rounded-sm px-2 py-1 text-xs focus:outline-none" />
                                  <button onClick={()=>savePrice(p)} className="text-xs bg-brand-green text-white px-2 py-1 rounded-sm">ok</button>
                                </div>
                              ) : (
                                <button onClick={()=>setEditPrices(prev=>({...prev,[p.id]:String(p.price)}))}
                                  className="text-sm font-medium text-gray-900 hover:text-brand-green transition-colors" title="Click to edit">
                                  {formatPrice(p.price)}
                                </button>
                              )}
                            </td>
                            <td className="px-3 py-3" onClick={e=>e.stopPropagation()}>
                              {saleEdit ? (
                                <div className="flex gap-1">
                                  <input type="number" autoFocus min="0" step="0.01" placeholder="sale" value={editPrices[saleId]}
                                    onChange={e=>setEditPrices(prev=>({...prev,[saleId]:e.target.value}))}
                                    onKeyDown={e=>{if(e.key==='Enter')saveSale(p,saleId);if(e.key==='Escape')setEditPrices(prev=>{const n={...prev};delete n[saleId];return n;});}}
                                    className="w-24 border border-red-300 rounded-sm px-2 py-1 text-xs focus:outline-none" />
                                  <button onClick={()=>saveSale(p,saleId)} className="text-xs bg-red-500 text-white px-2 py-1 rounded-sm">ok</button>
                                </div>
                              ) : (
                                <button onClick={()=>setEditPrices(prev=>({...prev,[saleId]:String(p.compare_price||'')}))} title="Click to set sale price">
                                  {p.compare_price && p.compare_price < p.price ? (
                                    <div>
                                      <span className="text-sm font-medium text-red-500">{formatPrice(p.compare_price)}</span>
                                      <span className="ml-1 text-[10px] font-bold text-white bg-red-500 px-1 py-0.5 rounded-sm">-{Math.round((1-p.compare_price/p.price)*100)}%</span>
                                    </div>
                                  ) : (
                                    <span className="text-xs text-gray-300 hover:text-brand-green transition-colors">+ sale</span>
                                  )}
                                </button>
                              )}
                            </td>
                            <td className="px-3 py-3" onClick={e=>e.stopPropagation()}>
                              {stockEdit ? (
                                <div className="flex gap-1">
                                  <input type="number" autoFocus min="0" value={editStocks[p.sku]}
                                    onChange={e=>setEditStocks(prev=>({...prev,[p.sku]:e.target.value}))}
                                    onKeyDown={e=>{if(e.key==='Enter')saveStock(p);if(e.key==='Escape')setEditStocks(prev=>{const n={...prev};delete n[p.sku];return n;});}}
                                    className="w-20 border border-brand-green rounded-sm px-2 py-1 text-xs focus:outline-none" />
                                  <button onClick={()=>saveStock(p)} className="text-xs bg-brand-green text-white px-2 py-1 rounded-sm">ok</button>
                                </div>
                              ) : (
                                <button onClick={()=>setEditStocks(prev=>({...prev,[p.sku]:String(stock)}))}
                                  className={`text-xs font-bold hover:underline ${dispStock<=0?'text-red-500':dispStock<=5?'text-brand-green':'text-emerald-600'}`}>
                                  {dispStock} units
                                </button>
                              )}
                            </td>
                            <td className="px-3 py-3" onClick={e=>e.stopPropagation()}>
                              <button onClick={()=>toggleStatus(p)} role="switch" aria-checked={p.status==='active'}
                                aria-label={p.name + (p.status==='active' ? ' is on the store' : ' is hidden')}
                                className={`relative w-10 h-6 rounded-full transition-colors ${p.status==='active'?'bg-brand-green':'bg-[#C9C2B9]'}`}>
                                <span className={`absolute top-[3px] w-[18px] h-[18px] rounded-full bg-white transition-all ${p.status==='active'?'right-[3px]':'left-[3px]'}`} />
                              </button>
                            </td>
                            <td className="px-3 py-3" onClick={e=>e.stopPropagation()}>
                              <div className="flex gap-1">
                                <button onClick={()=>setEditing(p)} className="text-[13px] font-semibold px-3 py-1.5 border border-[#D9D0C5] bg-white rounded-lg hover:border-brand-green">Edit</button>
                                <a href={'/p/'+p.sku} target="_blank" rel="noopener noreferrer" className="text-[13px] px-3 py-1.5 border border-[#D9D0C5] bg-white rounded-lg hover:border-brand-green">View</a>
                                <button onClick={()=>deleteProd(p)} aria-label={'Delete ' + p.name} className="text-[13px] px-3 py-1.5 border border-[#E8BDBD] text-[#9B2C2C] bg-white rounded-lg hover:bg-[#FDF3F3]">Delete</button>
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
                {/* Pagination */}
                {totalPages > 1 && (
                  <div className="flex items-center justify-between px-4 py-3 border-t border-gray-100 bg-gray-50 text-xs">
                    <span className="text-gray-400">{page*PAGE+1}-{Math.min((page+1)*PAGE,filtered.length)} of {filtered.length}</span>
                    <div className="flex gap-1">
                      <button onClick={()=>setPage(p=>Math.max(0,p-1))} disabled={page===0} className="px-3 py-1.5 border border-gray-200 rounded-sm hover:border-gray-400 disabled:opacity-40">Prev</button>
                      {Array.from({length:Math.min(totalPages,5)},(_,i)=>(
                        <button key={i} onClick={()=>setPage(i)} className={`px-3 py-1.5 border rounded-sm transition-colors ${i===page?'border-brand-green bg-brand-green text-brand-ivory':'border-gray-200 hover:border-gray-400'}`}>{i+1}</button>
                      ))}
                      <button onClick={()=>setPage(p=>Math.min(totalPages-1,p+1))} disabled={page===totalPages-1} className="px-3 py-1.5 border border-gray-200 rounded-sm hover:border-gray-400 disabled:opacity-40">Next</button>
                    </div>
                  </div>
                )}
              </div>

              <div id="quick-add" className="scroll-mt-24"><QuickAdd onAdded={loadProducts} /></div>
              <p className="text-xs text-[#5C5C5C] text-center">Tip: click a row to edit · click the photo to upload · click a price or stock number to change it</p>
            </div>
          )}

          {/* ══ ORDERS ════════════════════════════════════════════ */}
          {tab === 'orders' && (
            <AdminOrders orders={orders} products={products as any}
              view={orderView} onViewChange={v => { setOrderView(v); setSub(v); }}
              selectedId={selectedOrderId} onSelect={setSelectedOrderId}
              onVerify={verifyPayment} onReject={rejectPayment}
              onStatus={async (o, st) => { await updateOrder(o.id, st); }}
              onTracking={saveTracking} onBulk={bulkSetStatus}
              onAutoCancel={autoCancelOrders} onRefresh={loadOrders}
              getProofUrl={proofSignedUrl} openProof={openProof} />
          )}

          {/* ══ ANALYTICS ═════════════════════════════════════════ */}
          {tab === 'analytics' && analytics && (
            <div className="space-y-6 max-w-5xl">
              <AdminVisitors />
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
                {[
                  { label:'Revenue',   value:formatPrice(analytics.revenue) },
                  { label:'Orders',    value:analytics.total },
                  { label:'Avg Order', value:analytics.total>0?formatPrice(analytics.revenue/analytics.total):'P0' },
                  { label:'Paid',      value:analytics.byStatus?.paid||0 },
                ].map(({ label, value }) => (
                  <div key={label} className="bg-white border border-gray-200 rounded-xl p-5 shadow-sm">
                    <p className="text-2xl font-bold text-gray-900">{value}</p>
                    <p className="text-xs font-medium text-gray-400 uppercase tracking-wider mt-1">{label}</p>
                  </div>
                ))}
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
                <div className="bg-white border border-gray-200 rounded-xl p-6 shadow-sm">
                  <h3 className="text-sm font-semibold text-gray-700 mb-5">Orders by Status</h3>
                  <div className="space-y-3">
                    {Object.entries(analytics.byStatus).map(([status, count]: any) => (
                      <div key={status} className="flex items-center gap-3">
                        <span className="text-xs text-gray-500 w-20 capitalize">{status}</span>
                        <div className="flex-1 bg-gray-100 h-2 rounded-full overflow-hidden">
                          <div className="h-full bg-brand-green rounded-full transition-all" style={{ width:(count/analytics.total*100)+'%' }} />
                        </div>
                        <span className="text-xs font-semibold text-gray-700 w-6">{count}</span>
                      </div>
                    ))}
                  </div>
                </div>
                <div className="bg-white border border-gray-200 rounded-xl p-6 shadow-sm">
                  <h3 className="text-sm font-semibold text-gray-700 mb-5">Orders by Region</h3>
                  {Object.keys(analytics.byRegion).length > 0 ? (
                    <div className="space-y-3">
                      {Object.entries(analytics.byRegion).sort(([,a]:any,[,b]:any)=>b-a).map(([region, count]: any) => (
                        <div key={region} className="flex items-center gap-3">
                          <span className="text-xs text-gray-500 flex-1 truncate">{region}</span>
                          <div className="w-24 bg-gray-100 h-2 rounded-full overflow-hidden">
                            <div className="h-full bg-gray-800 rounded-full" style={{ width:(count/analytics.total*100)+'%' }} />
                          </div>
                          <span className="text-xs font-semibold text-gray-700 w-6">{count}</span>
                        </div>
                      ))}
                    </div>
                  ) : <p className="text-sm text-gray-400">No regional data yet</p>}
                </div>
              </div>
              {Object.keys(analytics.byDay).length > 0 && (
                <div className="bg-white border border-gray-200 rounded-xl p-6 shadow-sm">
                  <h3 className="text-sm font-semibold text-gray-700 mb-5">Revenue by Day (last 14 days)</h3>
                  <div className="overflow-x-auto">
                    <div className="flex items-end gap-2 h-36 min-w-max">
                      {Object.entries(analytics.byDay).sort(([a],[b])=>a.localeCompare(b)).slice(-14).map(([day, amount]: any) => {
                        const max = Math.max(...Object.values(analytics.byDay) as number[]);
                        const pct = max > 0 ? (amount/max)*100 : 0;
                        return (
                          <div key={day} className="flex flex-col items-center gap-1 flex-shrink-0">
                            <span className="text-[10px] text-gray-400">{formatPrice(amount)}</span>
                            <div className="w-9 bg-brand-green rounded-t-sm transition-all" style={{ height:Math.max(pct,4)+'%' }} title={day} />
                            <span className="text-[10px] text-gray-300">{day.slice(5)}</span>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* ══ PROMOS ════════════════════════════════════════════ */}
          {tab === 'promos' && (
            <div className="space-y-6 max-w-4xl">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                {promos.map(promo => (
                  <div key={promo.id} className={`bg-white border rounded-xl p-5 shadow-sm ${promo.active?'border-gray-200':'border-gray-100 opacity-60'}`}>
                    <div className="flex items-center justify-between mb-3">
                      <span className="font-mono text-lg font-bold text-gray-900">{promo.code}</span>
                      <span className={`text-xs px-2 py-0.5 rounded-sm ${promo.active?'bg-emerald-50 text-emerald-700':'bg-gray-100 text-gray-400'}`}>{promo.active?'Active':'Off'}</span>
                    </div>
                    <p className="text-sm font-semibold text-brand-green mb-1">{promo.type==='percent'?promo.value+'% OFF':promo.type==='fixed'?'P'+promo.value+' OFF':'FREE SHIPPING'}</p>
                    {promo.min_order>0&&<p className="text-xs text-gray-400">Min: P{promo.min_order}</p>}
                    <p className="text-xs text-gray-400 mt-0.5">Used: {promo.uses||0}{promo.max_uses?' / '+promo.max_uses:''}</p>
                    <div className="flex gap-2 mt-4">
                      <button onClick={async()=>{await supabase.from('promo_codes').update({active:!promo.active}).eq('id',promo.id);loadPromos();toast.success(promo.active?'Deactivated':'Activated');}}
                        className="text-xs px-3 py-1.5 border border-gray-200 rounded-sm hover:border-gray-400 transition-colors">{promo.active?'Deactivate':'Activate'}</button>
                      <button onClick={async()=>{if(!confirm('Delete '+promo.code+'?'))return;await supabase.from('promo_codes').delete().eq('id',promo.id);loadPromos();toast.success('Deleted');}}
                        className="text-xs px-3 py-1.5 border border-red-100 text-red-400 rounded-sm hover:border-red-300">Delete</button>
                    </div>
                  </div>
                ))}
                <div className="bg-gray-50 border-2 border-dashed border-gray-200 rounded-xl p-5">
                  <p className="text-xs font-semibold text-gray-500 uppercase tracking-wider mb-4">New Promo Code</p>
                  <PromoForm onSaved={loadPromos} />
                </div>
              </div>
            </div>
          )}

          {/* ══ REVIEWS ═══════════════════════════════════════════ */}
          {tab === 'reviews' && (
            <div className="space-y-4 max-w-4xl">
              <p className="text-sm text-gray-500">{reviews.length} total - {reviews.filter(r=>!r.verified).length} pending</p>
              {reviews.length === 0 ? (
                <div className="text-center py-20 bg-white rounded-xl border border-gray-200">
                  <p className="text-4xl mb-4">⭐</p><p className="text-gray-400">No reviews yet</p>
                </div>
              ) : reviews.map(r => (
                <div key={r.id} className={`bg-white border rounded-xl p-5 shadow-sm ${r.verified?'border-gray-200':'border-amber-200 bg-amber-50/30'}`}>
                  <div className="flex items-start justify-between gap-4">
                    <div className="flex-1">
                      <div className="flex items-center gap-3 mb-2 flex-wrap">
                        <span className="text-brand-green">{'*'.repeat(r.rating)+'_'.repeat(5-r.rating)}</span>
                        <span className="font-semibold text-sm text-gray-900">{r.customer_name}</span>
                        <span className="text-xs text-gray-400">{r.products?.name||r.sku}</span>
                        {!r.verified&&<span className="text-xs bg-amber-100 text-amber-700 px-2 py-0.5 rounded-sm font-medium">Pending</span>}
                        {r.verified&&<span className="text-xs bg-emerald-50 text-emerald-700 px-2 py-0.5 rounded-sm">Verified</span>}
                      </div>
                      <p className="text-sm text-gray-700">"{r.comment}"</p>
                      <p className="text-xs text-gray-400 mt-2">{formatDate(r.created_at)}</p>
                    </div>
                    <div className="flex gap-2 flex-shrink-0">
                      {!r.verified&&<button onClick={async()=>{await supabase.from('reviews').update({verified:true}).eq('id',r.id);loadReviews();toast.success('Approved!');}} className="text-xs px-3 py-1.5 bg-emerald-500 text-white rounded-sm hover:bg-emerald-600">Approve</button>}
                      <button onClick={async()=>{if(!confirm('Delete this review?'))return;await supabase.from('reviews').delete().eq('id',r.id);loadReviews();toast.success('Deleted');}} className="text-xs px-3 py-1.5 border border-red-100 text-red-400 rounded-sm hover:border-red-300">Delete</button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* ══ QR ════════════════════════════════════════════════ */}
          {tab === 'qr' && (
            <div className="space-y-6 max-w-5xl">
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                <div className="bg-white border border-gray-200 rounded-xl p-6 shadow-sm">
                  <h3 className="font-semibold text-gray-900 mb-1">Search QR</h3>
                  <p className="text-xs text-gray-400 mb-5">Enter SKU to generate a QR code</p>
                  <div className="flex gap-2 mb-5">
                    <input type="text" placeholder="e.g. AST-TOP-001" value={qrSku}
                      onChange={e=>setQrSku(e.target.value.toUpperCase())}
                      onKeyDown={e=>e.key==='Enter'&&searchQR()}
                      className="flex-1 border border-gray-200 rounded-lg px-3 py-2.5 text-sm font-mono focus:outline-none focus:border-gray-400" />
                    <button onClick={searchQR} className="bg-brand-green text-brand-ivory px-5 py-2.5 rounded-lg text-sm font-semibold hover:bg-brand-orange-light transition-colors">Generate</button>
                  </div>
                  {qrProd && (
                    <div className="text-center">
                      <img src={'https://api.qrserver.com/v1/create-qr-code/?size=250x250&data='+encodeURIComponent(APP+'/p/'+qrProd.sku)+'&bgcolor=FFFFFF&color=000000&margin=15'}
                        alt={qrProd.sku} className="mx-auto mb-3 w-44 h-44 border border-gray-200 rounded-lg" />
                      <p className="font-semibold text-sm text-gray-900">{qrProd.name}</p>
                      <p className="font-mono text-xs text-gray-400 mb-4">{qrProd.sku}</p>
                      <div className="flex gap-2 justify-center">
                        <a href={'https://api.qrserver.com/v1/create-qr-code/?size=600x600&data='+encodeURIComponent(APP+'/p/'+qrProd.sku)+'&bgcolor=FFFFFF&color=000000&margin=20'}
                          download={qrProd.sku+'.png'} target="_blank" rel="noopener noreferrer"
                          className="bg-brand-green text-brand-ivory text-xs px-4 py-2 rounded-lg hover:bg-brand-orange-light transition-colors">Download PNG</a>
                        <a href={'/p/'+qrProd.sku} target="_blank" rel="noopener noreferrer"
                          className="border border-gray-200 text-gray-600 text-xs px-4 py-2 rounded-sm hover:border-gray-400 transition-colors">View Page</a>
                      </div>
                    </div>
                  )}
                </div>
                <div className="bg-white border border-gray-200 rounded-xl p-6 shadow-sm">
                  <h3 className="font-semibold text-gray-900 mb-1">Bulk ZIP Download</h3>
                  <p className="text-xs text-gray-400 mb-5">All {products.length} QR codes - 600x600px - print-ready</p>
                  <div className="bg-gray-50 rounded-lg p-3 mb-5 font-mono text-xs text-gray-400 space-y-1">
                    {products.slice(0,4).map(p=><p key={p.sku}>{p.sku}.png</p>)}
                    {products.length>4&&<p className="text-gray-300">...{products.length-4} more</p>}
                  </div>
                  <button onClick={bulkQR} disabled={genZip||products.length===0}
                    className="w-full bg-brand-green text-brand-ivory py-3 text-sm font-medium rounded-lg hover:bg-gray-700 transition-colors disabled:opacity-50">
                    {genZip ? 'Generating...' : 'Download All ' + products.length + ' QR Codes (ZIP)'}
                  </button>
                </div>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-4">
                {products.map(p => (
                  <div key={p.sku} className="bg-white border border-gray-200 rounded-xl p-4 text-center shadow-sm">
                    <img src={'https://api.qrserver.com/v1/create-qr-code/?size=150x150&data='+encodeURIComponent(APP+'/p/'+p.sku)+'&bgcolor=FAFAF8&color=0A0A0A&margin=8'}
                      alt={p.sku} className="mx-auto mb-2 w-24 h-24 rounded-sm" />
                    <p className="font-mono text-xs text-gray-400 truncate">{p.sku}</p>
                    <p className="text-xs text-gray-700 truncate mb-2">{p.name}</p>
                    <a href={'https://api.qrserver.com/v1/create-qr-code/?size=600x600&data='+encodeURIComponent(APP+'/p/'+p.sku)+'&bgcolor=FFFFFF&color=000000&margin=20'}
                      download={p.sku+'.png'} target="_blank" rel="noopener noreferrer"
                      className="text-xs text-brand-green underline hover:opacity-80">Download</a>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* ══ SETTINGS ══════════════════════════════════════════ */}
          {tab === 'settings' && (
            <div className="max-w-3xl space-y-6">

              {/* Store Info */}
              <div id="settings-store" className="scroll-mt-24 bg-white border border-gray-200 rounded-xl overflow-hidden shadow-sm">
                <div className="px-5 py-4 border-b border-gray-100"><h3 className="font-semibold text-gray-900 text-sm">Store Info</h3></div>
                <div className="divide-y divide-gray-50">
                  {[{ label:'Store URL', value:'ast3r.store' },{ label:'Admin Email', value:'admin@ast3r.store' },{ label:'Contact', value:'inquiry@ast3r.store' },{ label:'Phone', value:'0967-4000-040' },{ label:'Instagram', value:'@ast3r.ph' },{ label:'Location', value:'SVC Amadeo, Cavite, PH' }].map(({ label, value }) => (
                    <div key={label} className="flex justify-between items-center px-5 py-3">
                      <span className="text-xs text-gray-500 uppercase tracking-wider">{label}</span>
                      <span className="text-xs font-semibold text-gray-700">{value}</span>
                    </div>
                  ))}
                </div>
              </div>

              {/* Shipping + System */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
                <div id="settings-shipping" className="scroll-mt-24 bg-white border border-gray-200 rounded-xl overflow-hidden shadow-sm">
                  <div className="px-5 py-4 border-b border-gray-100"><h3 className="font-semibold text-gray-900 text-sm">Shipping Rates</h3></div>
                  <div className="divide-y divide-gray-50">
                    {[{ label:'Metro Manila', value:'P100' },{ label:'Luzon', value:'P150' },{ label:'Visayas', value:'P200' },{ label:'Mindanao', value:'P250' },{ label:'International', value:'P800' }].map(({ label, value }) => (
                      <div key={label} className="flex justify-between px-5 py-2.5">
                        <span className="text-xs text-gray-500">{label}</span>
                        <span className="text-xs font-bold text-gray-700">{value}</span>
                      </div>
                    ))}
                  </div>
                </div>
                <div className="bg-white border border-gray-200 rounded-xl overflow-hidden shadow-sm">
                  <div className="px-5 py-4 border-b border-gray-100"><h3 className="font-semibold text-gray-900 text-sm">System</h3></div>
                  <div className="divide-y divide-gray-50">
                    {[{ label:'Products', value:String(stats.products) },{ label:'Orders', value:String(stats.orders) },{ label:'Revenue', value:formatPrice(stats.revenue) },{ label:'Stack', value:'Next.js + Supabase' }].map(({ label, value }) => (
                      <div key={label} className="flex justify-between px-5 py-2.5">
                        <span className="text-xs text-gray-500">{label}</span>
                        <span className="text-xs font-semibold text-gray-700">{value}</span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>

              {/* Payment QR Upload */}
              <div id="settings-payment" className="scroll-mt-24 bg-white border border-gray-200 rounded-xl p-5 space-y-4">
                <h3 className="font-semibold text-gray-900">Payment QR Code</h3>
                <p className="text-xs text-gray-400">This single QR image is shown full-width at checkout. Upload your GCash, Maya, or bank QR here.</p>
                <PaymentQRAdmin />
              </div>

              {/* Flash Sale Settings */}
              <div id="settings-flash" className="scroll-mt-24 bg-white border border-gray-200 rounded-xl p-5 space-y-4">
                <h3 className="font-semibold text-gray-900">Flash Sale Banner</h3>
                <FlashSaleAdmin />
              </div>

              <button onClick={signOut} className="w-full border border-red-200 text-red-500 py-3 text-sm rounded-xl hover:bg-red-50 transition-colors">Sign Out</button>
            </div>
          )}

        </main>
      </div>
    </div>
  );
}
