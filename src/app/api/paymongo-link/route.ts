// src/app/api/paymongo-link/route.ts
// The amount is read from the stored order, never from the browser.
import { NextRequest, NextResponse } from 'next/server';
import { createServiceClient } from '@/lib/supabase';

export async function POST(req: NextRequest) {
  try {
    const { orderCode } = await req.json();
    if (!orderCode || typeof orderCode !== 'string') {
      return NextResponse.json({ error: 'Missing orderCode' }, { status: 400 });
    }

    const SK = process.env.PAYMONGO_SECRET_KEY;
    if (!SK) return NextResponse.json({ error: 'Online payment is not available right now' }, { status: 503 });

    const supabase = createServiceClient();
    const { data: order } = await supabase
      .from('orders').select('order_code, total_amount, status, payment_method_type, customer_name')
      .eq('order_code', orderCode.toUpperCase()).maybeSingle();
    if (!order || order.status !== 'pending' || order.payment_method_type !== 'paymongo') {
      return NextResponse.json({ error: 'Order not found or not payable' }, { status: 404 });
    }

    const auth = Buffer.from(`${SK}:`).toString('base64');
    const APP_URL = process.env.NEXT_PUBLIC_APP_URL || 'https://www.ast3r.store';

    const pmRes = await fetch('https://api.paymongo.com/v1/links', {
      method: 'POST',
      headers: { 'Authorization': `Basic ${auth}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        data: {
          attributes: {
            amount: Math.round(Number(order.total_amount) * 100), // centavos
            description: `AST3R Order ${order.order_code}`,
            remarks: order.order_code,
            redirect: {
              success: `${APP_URL}/confirmation/${order.order_code}?payment=success`,
              failed:  `${APP_URL}/payment?order=${order.order_code}&payment=failed`,
            },
          },
        },
      }),
    });
    const pmData = await pmRes.json();
    if (!pmRes.ok) {
      console.error('PayMongo error:', pmData);
      return NextResponse.json({ error: 'Could not create payment link' }, { status: 400 });
    }

    const link = pmData.data?.attributes;
    return NextResponse.json({
      ok: true, checkoutUrl: link?.checkout_url, linkId: pmData.data?.id, referenceNumber: link?.reference_number,
    });
  } catch (err: any) {
    console.error('paymongo-link error:', err);
    return NextResponse.json({ error: 'Could not create payment link' }, { status: 500 });
  }
}
