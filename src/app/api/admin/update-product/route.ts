export const dynamic = 'force-dynamic';

import { NextRequest, NextResponse } from 'next/server';
import { createServiceClient } from '@/lib/supabase';
import { requireAdmin, isResponse } from '@/lib/adminAuth';

const ALLOWED = new Set([
  'name', 'description', 'price', 'compare_price', 'cost_price', 'image_url',
  'video_url', 'category', 'status', 'sizes', 'currency',
]);

export async function PATCH(req: NextRequest) {
  const auth = await requireAdmin(req);
  if (isResponse(auth)) return auth;

  try {
    const body = await req.json();
    const { id, sku, ...rest } = body || {};
    if (!id && !sku) return NextResponse.json({ error: 'id or sku required' }, { status: 400 });

    const updates: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(rest)) {
      if (!ALLOWED.has(k)) return NextResponse.json({ error: `Field not allowed: ${k}` }, { status: 400 });
      updates[k] = v;
    }
    if (!Object.keys(updates).length) return NextResponse.json({ error: 'Nothing to update' }, { status: 400 });
    for (const k of ['price', 'compare_price', 'cost_price']) {
      const v = updates[k];
      if (v !== undefined && v !== null && (typeof v !== 'number' || !isFinite(v) || v < 0)) {
        return NextResponse.json({ error: `Invalid ${k}` }, { status: 400 });
      }
    }

    const supabase = createServiceClient();
    const query = supabase.from('products').update(updates);
    const { data, error } = await (id ? query.eq('id', id) : query.eq('sku', sku)).select().single();

    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    return NextResponse.json({ ok: true, data });
  } catch (e: any) {
    return NextResponse.json({ error: e.message }, { status: 500 });
  }
}
