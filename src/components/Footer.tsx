// src/components/Footer.tsx
import Image from 'next/image';

const COLS = [
  { title: 'Shop', links: [['Women', '/#shop-women'], ['Kids', '/#shop-kids'], ['New in', '/#new'], ['Sale', '/#shop-sale']] },
  { title: 'Help', links: [['Track an order', '/track'], ['Returns & exchanges', '/returns'], ['Visit our store', '/store']] },
  { title: 'Contact', links: [['inquiry@ast3r.store', 'mailto:inquiry@ast3r.store'], ['0967-4000-040', 'tel:09674000040'], ['Instagram @ast3r.ph', 'https://instagram.com/ast3r.ph']] },
];

export default function Footer() {
  return (
    <footer className="bg-brand-ivory border-t border-brand-light">
      <div className="max-w-7xl mx-auto px-5 sm:px-8 pt-12 pb-8 flex flex-col lg:flex-row gap-10 lg:gap-16 lg:items-start lg:justify-between">
        {/* Master logo: shown as supplied, on its warm ivory ground */}
        <Image src="/brand/ast3r-logo-master.jpg" alt="AST3R — Effortless Lifestyle Fashion"
          width={1536} height={1024} className="w-[260px] sm:w-[300px] h-auto self-center lg:self-start" />
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-8 lg:gap-16 flex-1 lg:max-w-3xl">
          {COLS.map(({ title, links }) => (
            <nav key={title} aria-label={title} className={title === 'Contact' ? 'col-span-2 sm:col-span-1' : ''}>
              <p className="eyebrow text-brand-green mb-3">{title}</p>
              <ul className="space-y-1">
                {links.map(([label, href]) => (
                  <li key={label}>
                    <a href={href} className="inline-block py-1.5 text-sm text-brand-black hover:text-brand-green hover:underline underline-offset-4">
                      {label}
                    </a>
                  </li>
                ))}
              </ul>
            </nav>
          ))}
        </div>
      </div>
      <div className="max-w-7xl mx-auto px-5 sm:px-8 py-5 border-t border-brand-light flex flex-col sm:flex-row justify-between gap-2 text-xs text-brand-gray">
        <p>© {new Date().getFullYear()} AST3R®. All rights reserved.</p>
        <p>Effortless Lifestyle Fashion</p>
      </div>
    </footer>
  );
}
