// src/app/page.tsx — SERVER COMPONENT
import Image from 'next/image';
import Link  from 'next/link';
import { supabase }    from '@/lib/supabase';
import { formatPrice } from '@/lib/utils';
import Header          from '@/components/Header';
import Footer          from '@/components/Footer';
import HomeFilter      from '@/components/HomeFilter';
import FlashSaleBanner from '@/components/FlashSaleBanner';
import { HERO, DEPARTMENTS, NEW_IN, SETS, KIDS, type Feature } from '@/lib/homeContent';

export const revalidate = 0;

type Product = {
  id: string; sku: string; name: string; price: number; compare_price: number | null;
  image_url: string; category: string;
};

const peso = (n: number) => formatPrice(n).replace(/\.00$/, '');
const effectivePrice = (p: Product) =>
  p.compare_price !== null && p.compare_price > 0 && p.compare_price < p.price ? p.compare_price : p.price;

export default async function HomePage() {
  const [{ data: allProducts }, { data: inventoryData }, { data: sizeData }, { data: flashData }] = await Promise.all([
    supabase.from('products')
      .select('id, sku, name, price, compare_price, image_url, category, status')
      .eq('status', 'active')
      .order('created_at', { ascending: false }),
    supabase.from('inventory').select('sku, quantity'),
    supabase.from('size_inventory').select('sku, size, quantity'),
    supabase.from('settings').select('value').eq('key', 'flash_sale').single(),
  ]);

  const seen = new Set<string>();
  const products: Product[] = (allProducts || []).filter((p: any) => {
    if (seen.has(p.sku)) return false;
    seen.add(p.sku); return true;
  }).map((p: any) => ({ ...p, price: Number(p.price), compare_price: p.compare_price === null ? null : Number(p.compare_price) }));

  const invMap: Record<string, number> = {};
  (inventoryData || []).forEach((i: any) => { invMap[i.sku] = i.quantity; });
  const sizeMap: Record<string, string[]> = {};
  (sizeData || []).forEach((s: any) => {
    if (s.quantity > 0) (sizeMap[s.sku] ||= []).push(s.size);
  });
  const SIZE_ORDER = ['XS', 'S', 'M', 'L', 'XL', 'XXL', '3XL', '4XL', '5XL'];
  const sizeRank = (s: string) => {
    const n = parseInt(s, 10);
    if (!isNaN(n)) return n;
    const i = SIZE_ORDER.indexOf(s.toUpperCase());
    return i === -1 ? 999 : 100 + i;
  };
  Object.values(sizeMap).forEach(list => list.sort((a, b) => sizeRank(a) - sizeRank(b)));

  const bySku = new Map(products.map(p => [p.sku, p]));
  const women = products.filter(p => p.category !== 'Kids');
  const kids  = products.filter(p => p.category === 'Kids');
  const sets  = products.filter(p => p.category === 'Sets');
  const minPrice     = products.length ? Math.min(...products.map(effectivePrice)) : 0;
  const setsMinPrice = sets.length ? Math.min(...sets.map(effectivePrice)) : 0;
  const hero = bySku.get(HERO.sku);
  const flashSale = flashData?.value || null;

  const features = (list: Feature[]) =>
    list.map(f => ({ ...f, product: bySku.get(f.sku) })).filter(f => f.product) as (Feature & { product: Product })[];

  return (
    <>
      <Header />
      <main className="pt-16 bg-brand-ivory text-brand-black">
        <div className="bg-brand-green text-brand-white text-center text-xs sm:text-[13px] px-4 py-2.5">
          Shipping across the Philippines · Metro Manila from ₱100 · Track any order with your order code
        </div>
        <FlashSaleBanner sale={flashSale} />

        {/* ── HERO ─────────────────────────────────────────────── */}
        <section className="max-w-7xl mx-auto px-5 sm:px-8 pt-0 lg:pt-14 pb-14 sm:pb-20 grid grid-cols-1 lg:grid-cols-2 gap-8 lg:gap-14 items-center">
          <div className="order-2 lg:order-1 flex flex-col gap-5 sm:gap-6">
            <div className="flex items-center gap-3"><span className="accent-line" /><span className="eyebrow text-brand-green">Effortless lifestyle fashion</span></div>
            <h1 className="font-serif font-medium text-brand-green text-[44px] leading-[1.04] sm:text-6xl lg:text-[76px] lg:leading-[1.02] tracking-[-0.01em]">
              Everyday pieces,<br className="hidden sm:block" /> made to feel natural.
            </h1>
            <p className="text-base sm:text-[17px] text-[#3A3A3A] max-w-md">
              Thoughtfully selected dresses, sets and kidswear — easy to style, easy to wear{minPrice > 0 && <>, from {peso(minPrice)}</>}.
            </p>
            <div className="grid grid-cols-2 sm:flex gap-3 mt-1">
              <a href="#shop-women" className="btn-primary">Shop Women</a>
              <a href="#shop-kids" className="btn-outline">Shop Kids</a>
            </div>
          </div>
          <figure className="order-1 lg:order-2 relative -mx-5 sm:-mx-8 lg:mx-0">
            <Image src={HERO.image} alt={HERO.alt} width={582} height={1400} priority
              sizes="(max-width: 1024px) 100vw, 640px"
              className="w-full h-[520px] lg:h-[620px] object-cover object-[50%_22%]" />
            {hero && (
              <Link href={`/p/${hero.sku}`}
                className="absolute right-3 bottom-3 sm:left-5 sm:right-auto sm:bottom-5 bg-brand-ivory px-4 py-3 text-[13px] flex flex-col hover:bg-white">
                <span className="font-semibold">{hero.name}</span>
                <PriceLine p={hero} />
              </Link>
            )}
          </figure>
        </section>

        {/* ── DEPARTMENTS ──────────────────────────────────────── */}
        <section className="max-w-7xl mx-auto px-4 sm:px-8 pb-14 sm:pb-24 grid grid-cols-2 gap-2.5 sm:gap-6">
          <DeptTile href="#shop-women" image={DEPARTMENTS.women.image} alt={DEPARTMENTS.women.alt}
            title="Women" sub={`${women.length} pieces`} subLong="Dresses, tops, sets, bottoms, blazers" />
          <DeptTile href="#shop-kids" image={DEPARTMENTS.kids.image} alt={DEPARTMENTS.kids.alt}
            title="Kids" sub={`${kids.length} sets · ages 2–12`} />
        </section>

        {/* ── NEW IN ───────────────────────────────────────────── */}
        <section id="new" className="max-w-7xl mx-auto px-4 sm:px-8 pb-14 sm:pb-24 scroll-mt-20">
          <SectionHead eyebrow="Women" title="New in" link={{ href: '#shop-women', label: `View all ${women.length} pieces` }} />
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-x-2.5 sm:gap-x-6 gap-y-8 sm:gap-y-10">
            {features(NEW_IN).map(f => (
              <FeatureCard key={f.sku} f={f} stock={invMap[f.sku] ?? 0} sizes={sizeMap[f.sku]} />
            ))}
          </div>
        </section>

        {/* ── SETS BAND ────────────────────────────────────────── */}
        <section className="bg-brand-green text-brand-white">
          <div className="max-w-7xl mx-auto px-5 sm:px-8 py-12 sm:py-20 grid grid-cols-1 lg:grid-cols-[1fr_2fr] gap-8 lg:gap-14 items-center">
            <div className="flex flex-col gap-4 sm:gap-5">
              <div className="flex items-center gap-3"><span className="accent-line" /><span className="eyebrow text-brand-gold">Sets &amp; coords</span></div>
              <h2 className="font-serif font-medium text-[38px] sm:text-[56px] leading-[1.05]">One decision,<br className="hidden sm:block" /> a whole outfit.</h2>
              <p className="text-sm sm:text-base text-[#DCD6CF] max-w-sm">
                Matching sets that work as a pair or as separates. {sets.length} sets in the collection{setsMinPrice > 0 && <>, from {peso(setsMinPrice)}</>}.
              </p>
              <a href="#shop-women" className="hidden lg:inline-flex self-start items-center min-h-[48px] px-7 bg-brand-ivory text-brand-green text-sm font-semibold hover:bg-white">
                Explore sets
              </a>
            </div>
            <div className="grid grid-cols-2 gap-2.5 sm:gap-5">
              {features(SETS).map(f => (
                <FeatureCard key={f.sku} f={f} stock={invMap[f.sku] ?? 0} sizes={sizeMap[f.sku]} dark />
              ))}
            </div>
            <a href="#shop-women" className="lg:hidden flex items-center justify-center min-h-[48px] bg-brand-ivory text-brand-green text-sm font-semibold">
              Explore sets
            </a>
          </div>
        </section>

        {/* ── KIDS ─────────────────────────────────────────────── */}
        <section className="bg-brand-cream">
          <div className="max-w-7xl mx-auto px-4 sm:px-8 py-12 sm:py-24">
            <SectionHead eyebrow="Kids · ages 2–12" title="Play-ready sets" link={{ href: '#shop-kids', label: `View all ${kids.length} sets` }} />
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-x-2.5 sm:gap-x-6 gap-y-8 sm:gap-y-10">
              {features(KIDS).map(f => (
                <FeatureCard key={f.sku} f={f} stock={invMap[f.sku] ?? 0} sizes={sizeMap[f.sku]} rounded />
              ))}
            </div>
          </div>
        </section>

        {/* ── FULL COLLECTION ──────────────────────────────────── */}
        <section id="shop" className="max-w-7xl mx-auto px-4 sm:px-8 py-12 sm:py-24 scroll-mt-16 relative">
          <span id="shop-women" className="absolute -top-16" aria-hidden="true" />
          <span id="shop-kids"  className="absolute -top-16" aria-hidden="true" />
          <span id="shop-sale"  className="absolute -top-16" aria-hidden="true" />
          <SectionHead eyebrow={`${products.length} pieces`} title="Shop the collection" />
          <HomeFilter products={products} invMap={invMap} sizeMap={sizeMap} />
        </section>

        {/* ── SERVICE ──────────────────────────────────────────── */}
        <section className="border-t border-brand-light">
          <div className="max-w-7xl mx-auto px-5 sm:px-8 py-8 sm:py-11 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6 sm:gap-8">
            <Service title="Shipping nationwide" text="Metro Manila ₱100 · Luzon ₱150 · Visayas ₱200 · Mindanao ₱250"
              icon={<><path d="M3 7h11v9H3z" /><path d="M14 10h4l3 3v3h-7z" /><circle cx="7" cy="17.5" r="1.5" /><circle cx="17" cy="17.5" r="1.5" /></>} />
            <Service title="Pay by QR" text="GCash or bank transfer — upload your receipt at checkout"
              icon={<><rect x="3" y="3" width="7" height="7" /><rect x="14" y="3" width="7" height="7" /><rect x="3" y="14" width="7" height="7" /><path d="M14 14h3v3h-3zM18 18h3v3h-3z" /></>} />
            <Service title="Track your order" text="Use the code from your confirmation" href="/track"
              icon={<><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></>} />
            <Service title="Ask about sizing" text="Message us for fit and availability" href="https://instagram.com/ast3r.ph"
              icon={<path d="M4 5h16v11H8l-4 4z" />} />
          </div>
        </section>
      </main>
      <Footer />
    </>
  );
}

function PriceLine({ p, dark = false }: { p: Product; dark?: boolean }) {
  const onSale = p.compare_price !== null && p.compare_price > 0 && p.compare_price < p.price;
  return (
    <span className="text-[13px] sm:text-[15px]">
      <span className={`font-semibold ${dark ? 'text-brand-white' : 'text-brand-green'}`}>{peso(onSale ? p.compare_price! : p.price)}</span>
      {onSale && <s className={`ml-1.5 text-[13px] sm:text-sm ${dark ? 'text-[#B9B2AA]' : 'text-brand-gray'}`}>{peso(p.price)}</s>}
    </span>
  );
}

function sizeLabel(sizes?: string[]) {
  if (!sizes || !sizes.length) return null;
  if (sizes.length === 1 && /free/i.test(sizes[0])) return 'Free size';
  if (sizes.length === 1) return `Size ${sizes[0]} only`;
  return sizes.join(' · ');
}

function FeatureCard({ f, stock, sizes, dark = false, rounded = false }: {
  f: Feature & { product: Product }; stock: number; sizes?: string[]; dark?: boolean; rounded?: boolean;
}) {
  const p = f.product;
  const onSale = p.compare_price !== null && p.compare_price > 0 && p.compare_price < p.price;
  const soldOut = stock <= 0;
  const label = sizeLabel(sizes);
  return (
    <Link href={`/p/${p.sku}`} className={`group flex flex-col gap-2 sm:gap-3 ${dark ? 'text-brand-white' : 'text-brand-black'}`}>
      <div className={`relative aspect-[4/5] overflow-hidden bg-[#EFE7DF] ${rounded ? 'rounded-xl' : ''}`}>
        <Image src={f.image} alt={f.alt} fill sizes="(max-width: 1024px) 50vw, 25vw"
          className={`object-cover object-top transition-transform duration-700 group-hover:scale-[1.03] ${soldOut ? 'opacity-60' : ''}`} />
        {soldOut ? (
          <span className="absolute top-2 left-2 sm:top-3 sm:left-3 bg-brand-ivory text-brand-black text-[10px] sm:text-[11px] font-semibold tracking-[0.08em] px-2 py-1">SOLD OUT</span>
        ) : onSale ? (
          <span className="absolute top-2 left-2 sm:top-3 sm:left-3 bg-brand-green text-brand-white text-[10px] sm:text-[11px] font-semibold tracking-[0.08em] px-2 py-1">SALE</span>
        ) : stock <= 5 ? (
          <span className="absolute top-2 left-2 sm:top-3 sm:left-3 bg-brand-ivory text-brand-black text-[10px] sm:text-[11px] font-semibold tracking-[0.08em] px-2 py-1">{stock} LEFT</span>
        ) : null}
      </div>
      <div className="flex flex-col gap-0.5">
        <span className="text-[13px] sm:text-[15px] font-medium leading-snug group-hover:underline underline-offset-4">{p.name}</span>
        <PriceLine p={p} dark={dark} />
        {label && !dark && <span className="text-xs sm:text-[13px] text-brand-gray">{label}</span>}
      </div>
    </Link>
  );
}

function DeptTile({ href, image, alt, title, sub, subLong }: { href: string; image: string; alt: string; title: string; sub: string; subLong?: string }) {
  return (
    <a href={href} className="group relative block overflow-hidden">
      <Image src={image} alt={alt} width={1000} height={1250} sizes="50vw"
        className="w-full h-[260px] sm:h-[420px] lg:h-[520px] object-cover object-[50%_30%] transition-transform duration-700 group-hover:scale-[1.03]" />
      <div className="absolute inset-x-0 bottom-0 p-3.5 sm:p-8 bg-gradient-to-t from-[rgba(11,40,18,0.85)] to-transparent">
        <p className="font-serif text-[28px] sm:text-[44px] leading-none text-brand-white">{title}</p>
        <p className="text-xs sm:text-sm text-brand-white mt-1.5 sm:mt-2">
          {sub}{subLong && <span className="hidden sm:inline"> · {subLong}</span>}
        </p>
      </div>
    </a>
  );
}

function SectionHead({ eyebrow, title, link }: { eyebrow: string; title: string; link?: { href: string; label: string } }) {
  return (
    <div className="flex items-end justify-between gap-4 mb-5 sm:mb-8">
      <div>
        <p className="eyebrow text-[#6B5A35]">{eyebrow}</p>
        <h2 className="font-serif font-medium text-[34px] sm:text-5xl leading-[1.05] text-brand-green mt-1">{title}</h2>
      </div>
      {link && (
        <a href={link.href} className="text-[13px] sm:text-sm font-semibold text-brand-green underline-offset-[6px] hover:underline py-3 whitespace-nowrap">
          {link.label}
        </a>
      )}
    </div>
  );
}

function Service({ title, text, icon, href }: { title: string; text: string; icon: React.ReactNode; href?: string }) {
  const body = (
    <>
      <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="#0B2812" strokeWidth="1.5" aria-hidden="true" className="flex-shrink-0">{icon}</svg>
      <div>
        <p className="font-semibold text-sm">{title}</p>
        <p className="text-[13px] text-brand-gray">{text}</p>
      </div>
    </>
  );
  return href
    ? <a href={href} className="flex gap-3.5 items-start hover:text-brand-green">{body}</a>
    : <div className="flex gap-3.5 items-start">{body}</div>;
}
