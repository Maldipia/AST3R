export const dynamic = 'force-dynamic';

// src/app/api/order-lookup/route.ts
// Public order lookup for /track and /confirmation.
// Full order code → that order. Phone/email → masked summaries only.
import { NextRequest, NextResponse } from 'next/server';
import { createServiceClient } from '@/lib/supabase';

export async function POST(req: NextRequest) {
  try {
    const { order_code, contact } = await req.json();
    const code = typeof order_code === 'string' ? order_code.trim().toUpperCase() : '';
    const who  = typeof contact === 'string' ? contact.trim().slice(0, 120) : '';

    if (code && !/^AST3?R?-[A-Z0-9-]{4,20}$/.test(code)) return NextResponse.json({ order: null });
    if (!code && !who) return NextResponse.json({ error: 'Enter an order code or contact' }, { status: 400 });

    const supabase = createServiceClient();
    const { data, error } = await supabase.rpc('lookup_order', {
      p_order_code: code || null, p_contact: code ? null : who,
    });
    if (error) throw error;

    // Never expose internal order IDs (they open the packing-slip page)
    const strip = (o: any) => { if (!o) return null; const { id, ...rest } = o; return rest; };
    if (code) return NextResponse.json({ order: strip(data) });
    return NextResponse.json({ orders: Array.isArray(data) ? data.map(strip) : [] });
  } catch (err: any) {
    console.error('order-lookup error:', err);
    return NextResponse.json({ error: 'Lookup failed' }, { status: 500 });
  }
}
