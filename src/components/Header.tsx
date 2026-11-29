// src/components/Header.tsx
'use client';

import { useState } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import CartDrawer from './CartDrawer';

const NAV = [
  { label: 'Women',  href: '/#shop-women' },
  { label: 'Kids',   href: '/#shop-kids' },
  { label: 'New in', href: '/#new' },
  { label: 'Sale',   href: '/#shop-sale' },
];

const MORE = [
  { label: 'Track order', href: '/track' },
  { label: 'Returns',     href: '/returns' },
  { label: 'Visit store', href: '/store' },
  { label: 'Instagram',   href: 'https://instagram.com/ast3r.ph' },
];

export default function Header() {
  const [menuOpen, setMenuOpen] = useState(false);

  return (
    <>
      <header className="fixed top-0 left-0 right-0 z-50 bg-brand-ivory/95 backdrop-blur-md border-b border-brand-light">
        <div className="max-w-7xl mx-auto px-2 sm:px-8 h-16 flex items-center justify-between">

          {/* Left: mobile menu / desktop nav */}
          <div className="flex items-center flex-1">
            <button
              onClick={() => setMenuOpen(true)}
              className="md:hidden w-11 h-11 flex items-center justify-center text-brand-black"
              aria-label="Open menu" aria-expanded={menuOpen}>
              <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
                <path d="M4 7h16M4 12h16M4 17h16" />
              </svg>
            </button>
            <nav aria-label="Main" className="hidden md:flex items-center gap-7">
              {NAV.map(n => (
                <a key={n.label} href={n.href}
                  className="text-sm font-medium text-brand-black hover:text-brand-green hover:underline underline-offset-[6px] py-3">
                  {n.label}
                </a>
              ))}
            </nav>
          </div>

          {/* Centre: AST3R symbol (owner-supplied transparent asset) */}
          <Link href="/" aria-label="AST3R home" className="flex items-center">
            <Image src="/brand/ast3r-symbol.png" alt="AST3R" width={44} height={41} priority className="h-10 w-auto" />
          </Link>

          {/* Right */}
          <div className="flex items-center justify-end gap-5 flex-1 pr-2 sm:pr-0">
            <Link href="/track" className="hidden md:inline text-sm text-brand-black hover:text-brand-green hover:underline underline-offset-[6px] py-3">
              Track order
            </Link>
            <CartDrawer />
          </div>
        </div>
      </header>

      {/* Mobile menu */}
      <div className={`fixed inset-0 z-[60] transition-all duration-300 ${menuOpen ? 'visible' : 'invisible'}`}>
        <div className={`absolute inset-0 bg-black/40 transition-opacity duration-300 ${menuOpen ? 'opacity-100' : 'opacity-0'}`}
          onClick={() => setMenuOpen(false)} />
        <div className={`absolute left-0 top-0 bottom-0 w-80 max-w-[85vw] bg-brand-ivory transition-transform duration-300 ${menuOpen ? 'translate-x-0' : '-translate-x-full'}`}>
          <div className="flex items-center justify-between px-5 h-16 border-b border-brand-light">
            <Image src="/brand/ast3r-symbol.png" alt="AST3R" width={36} height={33} className="h-8 w-auto" />
            <button onClick={() => setMenuOpen(false)} aria-label="Close menu"
              className="w-11 h-11 flex items-center justify-center text-brand-black">
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" /></svg>
            </button>
          </div>
          <nav aria-label="Menu" className="px-5 py-6">
            {NAV.map(({ label, href }) => (
              <a key={label} href={href} onClick={() => setMenuOpen(false)}
                className="block py-3 font-serif text-3xl text-brand-green">
                {label}
              </a>
            ))}
            <div className="h-px bg-brand-light my-5" />
            {MORE.map(({ label, href }) => (
              <a key={label} href={href} onClick={() => setMenuOpen(false)}
                className="block py-3 text-sm font-medium text-brand-black">
                {label}
              </a>
            ))}
          </nav>
          <div className="absolute bottom-8 left-5 right-5 text-xs text-brand-gray space-y-1">
            <p>inquiry@ast3r.store</p>
            <p>0967-4000-040</p>
          </div>
        </div>
      </div>
    </>
  );
}
