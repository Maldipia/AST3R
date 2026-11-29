// src/app/layout.tsx
import type { Metadata } from 'next';
import { Toaster } from 'react-hot-toast';
import MetaPixel       from '@/components/MetaPixel';
import AnalyticsTracker from '@/components/AnalyticsTracker';
import WhatsAppButton  from '@/components/WhatsAppButton';
import { Suspense }  from 'react';
import './globals.css';

export const metadata: Metadata = {
  title:       'AST3R — Effortless Lifestyle Fashion',
  description: 'Thoughtfully selected dresses, sets and kidswear for everyday style. Shipping across the Philippines.',
  keywords:    ['fashion', 'clothing', 'Philippines', 'AST3R', 'dresses', 'coords', 'kidswear'],
  icons: {
    icon: [
      { url: '/favicon.svg', type: 'image/svg+xml' },
    ],
    shortcut: '/favicon.svg',
    apple: '/favicon.svg',
  },
  openGraph: {
    type:        'website',
    title:       'AST3R — Effortless Lifestyle Fashion',
    description: 'Thoughtfully selected dresses, sets and kidswear for everyday style.',
    siteName:    'AST3R Fashion',
    url:         'https://www.ast3r.store',
    images: [{
      url:    'https://www.ast3r.store/og-image.jpg',
      width:  1200,
      height: 630,
      alt:    'AST3R Fashion',
    }],
  },
  twitter: {
    card:        'summary_large_image',
    title:       'AST3R',
    description: 'Effortless lifestyle fashion.',
  },
  metadataBase: new URL('https://www.ast3r.store'),
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <link rel="icon" href="/favicon.svg" type="image/svg+xml" />
      </head>
      <body className="font-sans antialiased">
        {children}

        <WhatsAppButton />

        <Suspense fallback={null}><MetaPixel /></Suspense>
        <Suspense fallback={null}><AnalyticsTracker /></Suspense>
        <Toaster
          position="bottom-center"
          toastOptions={{
            style: {
              background:    '#0B2812',
              color:         '#FBF6F2',
              border:        '1px solid #0B2812',
              borderRadius:  '0px',
              fontSize:      '13px',
              letterSpacing: '0.02em',
              marginBottom:  '80px', // clear sticky buy bar on mobile
            },
            success: { iconTheme: { primary: '#BDA372', secondary: '#0B2812' } },
            error:   { iconTheme: { primary: '#EF4444', secondary: '#FBF6F2' } },
          }}
        />
      </body>
    </html>
  );
}
