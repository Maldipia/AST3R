'use client';
// Records one page_view per route change (product pages carry their item code).
import { useEffect } from 'react';
import { usePathname } from 'next/navigation';
import { track } from '@/lib/analytics';

export default function AnalyticsTracker() {
  const pathname = usePathname();
  useEffect(() => {
    if (!pathname) return;
    const m = pathname.match(/^\/p\/([^/?#]+)/);
    track('page_view', { p: pathname, ic: m ? decodeURIComponent(m[1]).toUpperCase() : undefined });
  }, [pathname]);
  return null;
}
