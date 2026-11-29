// src/components/admin/AdminSidebar.tsx
// Admin navigation: uppercase section labels with champagne-gold accents,
// expandable groups for sections with subpages, distinct active and
// expanded states.
'use client';

import { useEffect, useState } from 'react';
import Image from 'next/image';

export type AdminTab = 'dashboard' | 'products' | 'orders' | 'analytics' | 'promos' | 'reviews' | 'qr' | 'settings';

export type NavTarget = { tab: AdminTab; sub?: string };

type Leaf  = { label: string; target: NavTarget; badge?: number | string; alert?: boolean };
type Item  = Leaf & { icon: React.ReactNode; children?: Leaf[] };
type Section = { label?: string; items: Item[] };

const I = (d: React.ReactNode) => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true" className="flex-shrink-0">{d}</svg>
);
const ICONS = {
  today:    I(<path d="M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1z" />),
  orders:   I(<><path d="M4 7l8-4 8 4v10l-8 4-8-4z" /><path d="M4 7l8 4 8-4M12 11v10" /></>),
  products: I(<path d="M8 3l-5 4 3 3 2-1v12h8V9l2 1 3-3-5-4a4 4 0 0 1-8 0z" />),
  promos:   I(<><path d="M3 12V4h8l10 10-8 8z" /><circle cx="7.5" cy="8.5" r="1.5" /></>),
  reviews:  I(<path d="M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1-4.4-4.3 6.1-.9z" />),
  qr:       I(<><rect x="3" y="3" width="7" height="7" /><rect x="14" y="3" width="7" height="7" /><rect x="3" y="14" width="7" height="7" /><path d="M14 14h3v3h-3zM18 18h3v3h-3z" /></>),
  insights: I(<><path d="M3 17l6-6 4 4 8-8" /><path d="M15 7h6v6" /></>),
  settings: I(<><circle cx="12" cy="12" r="3" /><path d="M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M4.9 19.1L7 17M17 7l2.1-2.1" /></>),
};

export type SidebarCounts = {
  toVerify: number; toShip: number; products: number; lowStock: number; soldOut: number;
  promos: number; reviewsPending: number;
};

function buildNav(c: SidebarCounts): Section[] {
  return [
    { items: [{ label: 'Today', icon: ICONS.today, target: { tab: 'dashboard' } }] },
    {
      label: 'Sell',
      items: [
        {
          label: 'Orders', icon: ICONS.orders, target: { tab: 'orders', sub: 'verify' },
          badge: c.toVerify + c.toShip || undefined, alert: c.toVerify + c.toShip > 0,
          children: [
            { label: 'Verify payment', target: { tab: 'orders', sub: 'verify' }, badge: c.toVerify || undefined, alert: c.toVerify > 0 },
            { label: 'To ship',        target: { tab: 'orders', sub: 'toship' }, badge: c.toShip || undefined },
            { label: 'Shipped',        target: { tab: 'orders', sub: 'shipped' } },
            { label: 'Cancelled',      target: { tab: 'orders', sub: 'cancelled' } },
            { label: 'All orders',     target: { tab: 'orders', sub: 'all' } },
          ],
        },
        {
          label: 'Products', icon: ICONS.products, target: { tab: 'products', sub: 'all' }, badge: c.products,
          children: [
            { label: 'All products', target: { tab: 'products', sub: 'all' }, badge: c.products },
            { label: 'Running low',  target: { tab: 'products', sub: 'low' }, badge: c.lowStock || undefined },
            { label: 'Sold out',     target: { tab: 'products', sub: 'soldout' }, badge: c.soldOut || undefined },
            { label: 'Add product',  target: { tab: 'products', sub: 'add' } },
            { label: 'Import CSV',   target: { tab: 'products', sub: 'import' } },
            { label: 'Bulk sale',    target: { tab: 'products', sub: 'bulksale' } },
          ],
        },
      ],
    },
    {
      label: 'Marketing',
      items: [
        { label: 'Promo codes', icon: ICONS.promos, target: { tab: 'promos' }, badge: c.promos || undefined },
        { label: 'Reviews',     icon: ICONS.reviews, target: { tab: 'reviews' }, badge: c.reviewsPending || undefined, alert: c.reviewsPending > 0 },
        { label: 'QR codes',    icon: ICONS.qr, target: { tab: 'qr' } },
      ],
    },
    {
      label: 'Insights',
      items: [{ label: 'Sales & visitors', icon: ICONS.insights, target: { tab: 'analytics' } }],
    },
    {
      label: 'Settings',
      items: [
        {
          label: 'Store settings', icon: ICONS.settings, target: { tab: 'settings', sub: 'store' },
          children: [
            { label: 'Store details',     target: { tab: 'settings', sub: 'store' } },
            { label: 'Shipping rates',    target: { tab: 'settings', sub: 'shipping' } },
            { label: 'Payment QR',        target: { tab: 'settings', sub: 'payment' } },
            { label: 'Flash sale banner', target: { tab: 'settings', sub: 'flash' } },
          ],
        },
      ],
    },
  ];
}

const groupKey = (item: Item) => item.label;

export default function AdminSidebar({
  current, counts, email, onNavigate, onSignOut,
}: {
  current: NavTarget;
  counts: SidebarCounts;
  email?: string;
  onNavigate: (t: NavTarget) => void;
  onSignOut: () => void;
}) {
  const nav = buildNav(counts);
  const [open, setOpen] = useState<Set<string>>(new Set());

  // The group holding the current page is always expanded
  useEffect(() => {
    for (const s of nav) for (const it of s.items) {
      if (it.children && it.target.tab === current.tab) {
        setOpen(prev => prev.has(groupKey(it)) ? prev : new Set(prev).add(groupKey(it)));
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [current.tab]);

  const toggle = (k: string) => setOpen(prev => {
    const n = new Set(prev); n.has(k) ? n.delete(k) : n.add(k); return n;
  });

  const isLeafActive = (t: NavTarget) => t.tab === current.tab && (t.sub ?? '') === (current.sub ?? '');

  const Badge = ({ v, alert, onDark }: { v?: number | string; alert?: boolean; onDark?: boolean }) =>
    v === undefined ? null : alert
      ? <span className="ml-auto min-w-[22px] text-center text-[11px] font-bold rounded-full px-2 py-0.5 bg-[#B4530A] text-white">{v}</span>
      : <span className={`ml-auto text-xs font-semibold ${onDark ? 'text-brand-ivory/80' : 'text-[#5C5C5C]'}`}>{v}</span>;

  return (
    <div className="h-full flex flex-col bg-[#FBF8F4]">
      <div className="flex items-center gap-2.5 px-5 h-16 border-b border-[#E6DED4] flex-shrink-0">
        <Image src="/brand/ast3r-symbol.png" alt="AST3R" width={34} height={31} className="h-8 w-auto" />
        <span className="text-[15px] font-semibold text-brand-black">Admin</span>
      </div>

      <nav aria-label="Admin" className="flex-1 overflow-y-auto px-3 pt-3 pb-6">
        {nav.map((section, si) => (
          <div key={si} className={si > 0 ? 'mt-5' : ''}>
            {section.label && (
              <div className="flex items-center gap-2 px-3 mb-1.5">
                <span className="h-px w-3 bg-brand-gold" aria-hidden="true" />
                <span className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[#7A6433]">{section.label}</span>
                <span className="h-px flex-1 bg-[#EDE3D2]" aria-hidden="true" />
              </div>
            )}
            <ul className="space-y-0.5">
              {section.items.map(item => {
                const k = groupKey(item);
                const hasKids = !!item.children?.length;
                const expanded = hasKids && open.has(k);
                const inGroup = item.target.tab === current.tab;
                const leafActive = !hasKids && isLeafActive(item.target);

                return (
                  <li key={k}>
                    {hasKids ? (
                      <button type="button" aria-expanded={expanded} aria-controls={`nav-${k}`}
                        onClick={() => { toggle(k); if (!expanded && !inGroup) onNavigate(item.target); }}
                        className={`w-full flex items-center gap-2.5 min-h-[40px] px-3 rounded-lg text-sm text-left transition-colors ${
                          expanded
                            ? 'bg-[#EFE6D6] text-brand-green font-semibold shadow-[inset_0_0_0_1px_#E3D5BA]'
                            : 'text-[#2B2B2B] font-medium hover:bg-[#EFE9E1] hover:text-brand-green'
                        }`}>
                        {item.icon}
                        <span>{item.label}</span>
                        <Badge v={item.badge} alert={item.alert && !expanded} />
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" strokeWidth="2.2" aria-hidden="true"
                          className={`flex-shrink-0 transition-transform ${item.badge === undefined || expanded ? 'ml-auto' : 'ml-1.5'} ${expanded ? 'rotate-90 stroke-brand-gold' : 'stroke-[#8A8A8A]'}`}>
                          <path d="M9 6l6 6-6 6" />
                        </svg>
                      </button>
                    ) : (
                      <button type="button" onClick={() => onNavigate(item.target)} aria-current={leafActive ? 'page' : undefined}
                        className={`relative w-full flex items-center gap-2.5 min-h-[40px] px-3 rounded-lg text-sm text-left transition-colors ${
                          leafActive
                            ? 'bg-brand-green text-brand-ivory font-semibold shadow-[inset_3px_0_0_#BDA372]'
                            : 'text-[#2B2B2B] font-medium hover:bg-[#EFE9E1] hover:text-brand-green'
                        }`}>
                        {item.icon}
                        <span>{item.label}</span>
                        <Badge v={item.badge} alert={item.alert} onDark={leafActive} />
                      </button>
                    )}

                    {hasKids && expanded && (
                      <ul id={`nav-${k}`} className="mt-1 mb-2 ml-[21px] pl-3 border-l border-[#D9C79F] space-y-0.5">
                        {item.children!.map(ch => {
                          const active = isLeafActive(ch.target);
                          return (
                            <li key={ch.label}>
                              <button type="button" onClick={() => onNavigate(ch.target)} aria-current={active ? 'page' : undefined}
                                className={`relative w-full flex items-center min-h-[36px] px-3 rounded-md text-[13px] text-left transition-colors ${
                                  active
                                    ? 'bg-brand-green text-brand-ivory font-semibold'
                                    : 'text-[#3A3A3A] hover:bg-[#EFE9E1] hover:text-brand-green'
                                }`}>
                                {active && <span className="absolute -left-[13px] top-1.5 bottom-1.5 w-[3px] rounded-full bg-brand-gold" aria-hidden="true" />}
                                <span>{ch.label}</span>
                                <Badge v={ch.badge} alert={ch.alert} onDark={active} />
                              </button>
                            </li>
                          );
                        })}
                      </ul>
                    )}
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </nav>

      <div className="px-5 py-4 border-t border-[#E6DED4] text-[13px] space-y-2 flex-shrink-0">
        <a href="/" target="_blank" rel="noopener noreferrer" className="block font-semibold text-brand-green hover:underline">View store ↗</a>
        {email && <p className="text-[#5C5C5C] truncate">{email}</p>}
        <button onClick={onSignOut} className="w-full min-h-[36px] rounded-lg border border-[#D9D0C5] bg-white text-[13px] font-semibold hover:border-brand-green">
          Sign out
        </button>
      </div>
    </div>
  );
}
