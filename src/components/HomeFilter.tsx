// src/components/HomeFilter.tsx
'use client';

import { useState, useMemo, useEffect, useCallback } from 'react';
import { track } from '@/lib/analytics';
import Image from 'next/image';
import Link  from 'next/link';
import { formatPrice } from '@/lib/utils';
import { toggleWishlist, getWishlist } from '@/lib/wishlist';

type Product = {
  id: string; sku: string; name: string;
  price: number; compare_price: number | null;
  image_url: string; category: string;
};

type Dept = 'all' | 'women' | 'kids';

// Kids age bands, matched against in-stock sizes like "2yr" … "12yr"
const AGE_BANDS = [
  { id: '2-4',  label: '2–4 yrs',  min: 2, max: 4 },
  { id: '5-7',  label: '5–7 yrs',  min: 5, max: 7 },
  { id: '8-12', label: '8–12 yrs', min: 8, max: 12 },
];

const peso = (n: number) => formatPrice(n).replace(/\.00$/, '');

function ages(sizes: string[] = []) {
  return sizes.map(s => parseInt(s, 10)).filter(n => !isNaN(n));
}

export default function HomeFilter({
  products,
  invMap = {},
  sizeMap = {},
}: {
  products: Product[];
  invMap?: Record<string, number>;
  sizeMap?: Record<string, string[]>;
}) {
  const [dept,   setDept]   = useState<Dept>('all');
  const [cat,    setCat]    = useState('All');
  const [age,    setAge]    = useState<string | null>(null);
  const [sale,   setSale]   = useState(false);
  const [search, setSearch] = useState('');
  const [wishlist, setWishlist] = useState<string[]>([]);

  // analytics: record a search once the shopper pauses typing
  useEffect(() => {
    const q = search.trim();
    if (q.length < 2) return;
    const t = setTimeout(() => track('search', { d: { q: q.slice(0, 60) } }), 1200);
    return () => clearTimeout(t);
  }, [search]);

  useEffect(() => {
    setWishlist(getWishlist());
    const onUpdate = () => setWishlist(getWishlist());
    window.addEventListener('wishlist-updated', onUpdate);
    return () => window.removeEventListener('wishlist-updated', onUpdate);
  }, []);

  // Header/footer links (#shop-women, #shop-kids, #shop-sale) pick the tab
  useEffect(() => {
    const apply = () => {
      const h = window.location.hash;
      if (h === '#shop-women') { setDept('women'); setCat('All'); setAge(null); setSale(false); }
      else if (h === '#shop-kids') { setDept('kids'); setCat('All'); setAge(null); setSale(false); }
      else if (h === '#shop-sale') { setDept('all'); setCat('All'); setAge(null); setSale(true); }
    };
    apply();
    window.addEventListener('hashchange', apply);
    return () => window.removeEventListener('hashchange', apply);
  }, []);

  const handleWishlist = useCallback((e: React.MouseEvent, sku: string) => {
    e.preventDefault();
    e.stopPropagation();
    toggleWishlist(sku);
  }, []);

  const womenCats = useMemo(
    () => ['All', ...Array.from(new Set(products.filter(p => p.category !== 'Kids').map(p => p.category)))],
    [products],
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const band = AGE_BANDS.find(b => b.id === age);
    return products.filter(p => {
      const isKids = p.category === 'Kids';
      if (dept === 'women' && isKids) return false;
      if (dept === 'kids' && !isKids) return false;
      if (dept === 'women' && cat !== 'All' && p.category !== cat) return false;
      if (dept === 'kids' && band && !ages(sizeMap[p.sku]).some(a => a >= band.min && a <= band.max)) return false;
      if (sale && !(p.compare_price !== null && p.compare_price > 0 && p.compare_price < p.price)) return false;
      if (q && !p.name.toLowerCase().includes(q) && !p.sku.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [products, dept, cat, age, sale, search, sizeMap]);

  const pickDept = (d: Dept) => {
    setDept(d); setCat('All'); setAge(null);
    if (d !== 'all') track('category_view', { d: { category: d === 'women' ? 'Women' : 'Kids' } });
  };
  const pickCat = (c: string) => { setCat(c); if (c !== 'All') track('category_view', { d: { category: c } }); };
  const clear = () => { setDept('all'); setCat('All'); setAge(null); setSale(false); setSearch(''); };
  const filtering = dept !== 'all' || cat !== 'All' || age || sale || search;

  const chip = (on: boolean) =>
    `flex-shrink-0 min-h-[40px] px-4 rounded-full border text-[13px] font-medium transition-colors ${
      on ? 'bg-brand-green border-brand-green text-brand-white' : 'bg-white border-[#D8CFC4] text-brand-black hover:border-brand-green'
    }`;

  return (
    <div>
      {/* Department tabs + search */}
      <div className="flex flex-col sm:flex-row sm:items-center gap-4 mb-4">
        <div role="tablist" aria-label="Department" className="flex border-b border-brand-light flex-1">
          {([['all', 'All'], ['women', 'Women'], ['kids', 'Kids']] as [Dept, string][]).map(([d, label]) => (
            <button key={d} role="tab" aria-selected={dept === d} onClick={() => pickDept(d)}
              className={`px-4 sm:px-5 py-3 text-sm font-semibold border-b-2 -mb-px transition-colors ${
                dept === d ? 'text-brand-green border-brand-green' : 'text-brand-gray border-transparent hover:text-brand-black'
              }`}>
              {label}
            </button>
          ))}
        </div>
        <label className="relative w-full sm:w-56 flex-shrink-0">
          <span className="sr-only">Search products</span>
          <input type="search" placeholder="Search" value={search} onChange={e => setSearch(e.target.value)}
            className="w-full bg-white border border-[#D8CFC4] rounded-full min-h-[40px] pl-10 pr-4 text-sm text-brand-black placeholder:text-brand-gray focus:outline-none focus:border-brand-green" />
          <svg className="absolute left-3.5 top-1/2 -translate-y-1/2" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#5C5C5C" strokeWidth="1.8" aria-hidden="true">
            <circle cx="11" cy="11" r="7" /><path d="M20 20l-3.5-3.5" />
          </svg>
        </label>
      </div>

      {/* Sub-filters */}
      <div role="group" aria-label="Filters" className="flex gap-2 overflow-x-auto -mx-4 px-4 sm:mx-0 sm:px-0 sm:flex-wrap pb-1 mb-6 sm:mb-8">
        {dept === 'women' && womenCats.map(c => (
          <button key={c} aria-pressed={cat === c} onClick={() => pickCat(c)} className={chip(cat === c)}>{c}</button>
        ))}
        {dept === 'kids' && (
          <>
            <button aria-pressed={!age} onClick={() => setAge(null)} className={chip(!age)}>All ages</button>
            {AGE_BANDS.map(b => (
              <button key={b.id} aria-pressed={age === b.id} onClick={() => setAge(b.id)} className={chip(age === b.id)}>{b.label}</button>
            ))}
          </>
        )}
        <button aria-pressed={sale} onClick={() => setSale(!sale)} className={chip(sale)}>On sale</button>
      </div>

      {filtering && (
        <div className="flex items-center justify-between mb-6 text-[13px]">
          <p className="text-brand-gray">{filtered.length} result{filtered.length !== 1 ? 's' : ''}</p>
          <button onClick={clear} className="font-semibold text-brand-green underline underline-offset-4 py-2">Clear filters</button>
        </div>
      )}

      {filtered.length > 0 ? (
        <div className="grid grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-x-2.5 sm:gap-x-6 gap-y-8 sm:gap-y-12">
          {filtered.map(product => {
            const stock     = invMap[product.sku] ?? 0;
            const salePrice = product.compare_price;
            const origPrice = product.price;
            const isOnSale  = salePrice !== null && salePrice > 0 && salePrice < origPrice;
            const isSoldOut  = stock <= 0;
            const isLowStock = !isSoldOut && stock <= 5;
            const saved = wishlist.includes(product.sku);

            return (
              <Link key={product.sku} href={`/p/${product.sku}`} className="group flex flex-col gap-2 sm:gap-3">
                <div className={`relative aspect-[4/5] bg-[#EFE7DF] overflow-hidden ${product.category === 'Kids' ? 'rounded-xl' : ''}`}>
                  {product.image_url ? (
                    <Image src={product.image_url} alt={product.name} fill
                      className={`object-cover object-top transition-transform duration-700 ease-out group-hover:scale-[1.03] ${isSoldOut ? 'opacity-50 grayscale' : ''}`}
                      sizes="(max-width: 1024px) 50vw, (max-width: 1280px) 33vw, 25vw" />
                  ) : (
                    <div className="absolute inset-0 flex items-center justify-center">
                      <img src="/brand/ast3r-symbol.png" alt="" aria-hidden="true" className="w-10 opacity-25" />
                    </div>
                  )}

                  <div className="absolute top-2 left-2 sm:top-3 sm:left-3 flex flex-col gap-1.5">
                    {isSoldOut
                      ? <span className="bg-brand-ivory text-brand-black text-[10px] sm:text-[11px] font-semibold tracking-[0.08em] px-2 py-1">SOLD OUT</span>
                      : isOnSale
                        ? <span className="bg-brand-green text-brand-white text-[10px] sm:text-[11px] font-semibold tracking-[0.08em] px-2 py-1">SALE</span>
                        : isLowStock
                          ? <span className="bg-brand-ivory text-brand-black text-[10px] sm:text-[11px] font-semibold tracking-[0.08em] px-2 py-1">{stock} LEFT</span>
                          : null}
                  </div>

                  <button onClick={(e) => handleWishlist(e, product.sku)}
                    className="absolute bottom-2 right-2 w-10 h-10 flex items-center justify-center bg-brand-ivory/90 hover:bg-brand-ivory rounded-full"
                    aria-label={saved ? `Remove ${product.name} from wishlist` : `Save ${product.name} to wishlist`} aria-pressed={saved}>
                    <svg width="18" height="18" viewBox="0 0 24 24" fill={saved ? '#0B2812' : 'none'} stroke={saved ? '#0B2812' : '#5C5C5C'} strokeWidth="1.8" aria-hidden="true">
                      <path d="M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z" />
                    </svg>
                  </button>
                </div>

                <div className="flex flex-col gap-0.5">
                  <h3 className="text-[13px] sm:text-[15px] font-medium text-brand-black leading-snug line-clamp-2 group-hover:underline underline-offset-4">
                    {product.name}
                  </h3>
                  <p className="text-[13px] sm:text-[15px]">
                    {isOnSale ? (
                      <>
                        <span className="font-semibold text-brand-green">{peso(salePrice!)}</span>
                        <s className="ml-1.5 text-brand-gray text-[13px] sm:text-sm">{peso(origPrice)}</s>
                      </>
                    ) : (
                      <span className="font-semibold text-brand-green">{peso(origPrice)}</span>
                    )}
                  </p>
                </div>
              </Link>
            );
          })}
        </div>
      ) : (
        <div className="py-20 text-center">
          <p className="text-brand-gray text-sm mb-4">No pieces match these filters.</p>
          <button onClick={clear} className="text-sm font-semibold text-brand-green underline underline-offset-4">Clear filters</button>
        </div>
      )}
    </div>
  );
}
