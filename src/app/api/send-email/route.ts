export const dynamic = 'force-dynamic';

// src/app/api/send-email/route.ts
// Admin-only. Order confirmation emails are sent by /api/create-order itself.
import { NextRequest, NextResponse } from 'next/server';
import { sendOrderConfirmation, sendAdminOrderAlert, sendShippingUpdate } from '@/lib/email';
import { createServiceClient } from '@/lib/supabase';
import { requireAdmin, isResponse } from '@/lib/adminAuth';

export async function POST(req: NextRequest) {
  let body: any;
  try { body = await req.json(); } catch { return NextResponse.json({ error: 'Invalid request' }, { status: 400 }); }
  const { type, order_code } = body || {};

  // Return requests: not delivered yet (tracked as B8, Phase 1). Accept without sending.
  if (type === 'return_request') return NextResponse.json({ ok: true, delivered: false });

  const auth = await requireAdmin(req);
  if (isResponse(auth)) return auth;

  try {
    if (type !== 'confirmation' && type !== 'status_update') {
      return NextResponse.json({ error: 'Unknown email type' }, { status: 400 });
    }
    const supabase = createServiceClient();
    const { data: order, error } = await supabase
      .from('orders')
      .select(`*, order_items(sku, quantity, price, size, products(name))`)
      .eq('order_code', order_code)
      .single();
    if (error || !order) return NextResponse.json({ error: 'Order not found' }, { status: 404 });

    const items = (order.order_items || []).map((i: any) => ({
      name: i.products?.name || i.sku, sku: i.sku, quantity: i.quantity, price: i.price,
    }));

    if (type === 'confirmation') {
      const payment = await supabase.from('payments').select('payment_method').eq('order_id', order.id).single();
      await sendOrderConfirmation({
        order_code: order.order_code, customer_name: order.customer_name, email: order.email, items,
        subtotal: order.subtotal || order.total_amount, shipping_fee: order.shipping_fee || 0,
        total_amount: order.total_amount, region: order.region || '', courier: order.courier || '',
        address_full: order.address_full, payment_method: payment.data?.payment_method || 'Unknown',
      });
      await sendAdminOrderAlert({
        order_code: order.order_code, customer_name: order.customer_name, contact_number: order.contact_number,
        email: order.email, total_amount: order.total_amount,
        payment_method: payment.data?.payment_method || 'Unknown', region: order.region || '',
        items: items.map((i: any) => ({ sku: i.sku, quantity: i.quantity })),
      });
    }

    if (type === 'status_update') {
      await sendShippingUpdate({
        order_code: order.order_code, customer_name: order.customer_name, email: order.email,
        courier: order.courier || '', tracking_number: body.tracking_number, status: order.status,
      });
    }

    return NextResponse.json({ ok: true });
  } catch (err: any) {
    console.error('Email API error:', err);
    return NextResponse.json({ error: 'Email failed' }, { status: 500 });
  }
}
