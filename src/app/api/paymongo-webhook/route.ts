export const dynamic = 'force-dynamic';

// src/app/api/paymongo-webhook/route.ts
// Verifies the Paymongo-Signature header before trusting any event.
// With no PAYMONGO_WEBHOOK_SECRET configured the webhook stays closed (503).
import { NextRequest, NextResponse } from 'next/server';
import crypto from 'crypto';
import { createServiceClient } from '@/lib/supabase';

const MAX_AGE_SECONDS = 300;

function verifySignature(raw: string, header: string, secret: string): boolean {
  const parts = Object.fromEntries(
    header.split(',').map(p => p.trim().split('=')).filter(kv => kv.length === 2) as [string, string][]
  );
  const t = Number(parts.t);
  if (!t || Math.abs(Date.now() / 1000 - t) > MAX_AGE_SECONDS) return false;
  const given = parts.li || parts.te; // live or test mode signature
  if (!given || !/^[0-9a-f]{64}$/i.test(given)) return false;
  const expected = crypto.createHmac('sha256', secret).update(`${parts.t}.${raw}`).digest('hex');
  return crypto.timingSafeEqual(Buffer.from(expected, 'hex'), Buffer.from(given, 'hex'));
}

export async function POST(req: NextRequest) {
  const secret = process.env.PAYMONGO_WEBHOOK_SECRET;
  if (!secret) return NextResponse.json({ error: 'Webhook not configured' }, { status: 503 });

  const raw = await req.text();
  const sig = req.headers.get('paymongo-signature') || '';
  if (!sig || !verifySignature(raw, sig, secret)) {
    return NextResponse.json({ error: 'Invalid signature' }, { status: 401 });
  }

  try {
    const event = JSON.parse(raw)?.data?.attributes;
    const type  = event?.type;
    if (type !== 'payment.paid' && type !== 'link.payment.paid') return NextResponse.json({ received: true });

    const payment = event?.data?.attributes || {};
    const text = `${payment.remarks || ''} ${payment.description || ''}`;
    const orderCode = text.match(/AST-[A-Z0-9]{8}/)?.[0];
    const amount = typeof payment.amount === 'number' ? payment.amount / 100 : null;
    if (!orderCode || amount === null) {
      console.warn('PayMongo webhook: missing order code or amount');
      return NextResponse.json({ received: true });
    }

    const supabase = createServiceClient();
    const { data, error } = await supabase.rpc('confirm_online_payment', {
      p_order_code: orderCode, p_amount: amount, p_reference: event?.data?.id || null,
    });
    if (error) throw error;
    if (!(data as any)?.ok) console.warn('PayMongo webhook not applied:', orderCode, (data as any)?.reason);
    return NextResponse.json({ received: true });
  } catch (err: any) {
    console.error('paymongo-webhook error:', err);
    return NextResponse.json({ error: 'Webhook processing failed' }, { status: 500 });
  }
}
