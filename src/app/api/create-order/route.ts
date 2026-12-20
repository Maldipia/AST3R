export const dynamic = 'force-dynamic';

// src/app/api/create-order/route.ts
// Prices, shipping, promo and totals are computed in the database
// (create_order_secure). Browser-sent amounts are only compared, never stored.
import { NextRequest, NextResponse } from 'next/server';
import { createServiceClient } from '@/lib/supabase';
import { sendOrderConfirmation, sendAdminOrderAlert } from '@/lib/email';

const CUSTOMER_ERRORS: Record<string, string> = {
  INVALID_ORDER_CODE:       'Invalid order reference. Please try again.',
  INVALID_PAYMENT_METHOD:   'Please choose a valid payment method.',
  MISSING_CUSTOMER_DETAILS: 'Please complete your name, phone and address.',
  EMPTY_CART:               'Your cart is empty.',
  INVALID_QUANTITY:         'One of the quantities in your cart is not valid.',
  PRODUCT_UNAVAILABLE:      'An item in your cart is no longer available.',
  INVALID_REGION:           'Please select your shipping region again.',
  PROMO_INVALID:            'That promo code can no longer be used.',
  PRICE_CHANGED:            'Prices changed since you started checkout. Please review your order total and try again.',
  OUT_OF_STOCK:             'Sorry, an item or size in your cart just sold out.',
};

function friendly(msg: string): { status: number; error: string; code: string } {
  const code = (msg.match(/([A-Z_]{5,})/)?.[1]) || '';
  if (CUSTOMER_ERRORS[code]) return { status: code === 'OUT_OF_STOCK' || code === 'PRICE_CHANGED' ? 409 : 400, error: CUSTOMER_ERRORS[code], code };
  return { status: 500, error: 'Could not place the order. Please try again.', code: 'SERVER_ERROR' };
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const { orderCode, orderForm, cart, total, promoData, giftWrap, giftMsg, method, proofPath, analytics } = body || {};
    if (!orderForm || !Array.isArray(cart)) {
      return NextResponse.json({ error: 'Invalid request' }, { status: 400 });
    }
    const methodType = String(method?.type || 'gcash').toLowerCase();

    // Only accept proof paths in our own naming scheme (no full URLs, no traversal)
    const safeProof = typeof proofPath === 'string' && /^proof-AST-[A-Z0-9]{8}\.[a-z0-9]{2,5}$/i.test(proofPath)
      ? proofPath : null;

    const supabase = createServiceClient();
    const { data, error } = await supabase.rpc('create_order_secure', {
      p: {
        order_code:     orderCode,
        payment_method: methodType,
        region_id:      orderForm.region_id,
        region_label:   orderForm.region_label,
        courier:        orderForm.courier,
        customer: {
          customer_name:  orderForm.customer_name,
          contact_number: orderForm.contact_number,
          email:          orderForm.email,
          address_full:   orderForm.address_full,
          barangay:       orderForm.barangay,
          notes:          orderForm.special_req || orderForm.notes,
          special_req:    orderForm.special_req,
        },
        items: cart.map((i: any) => ({ sku: i.sku, quantity: i.quantity, size: i.size || null })),
        gift_wrap:    !!giftWrap,
        gift_message: giftMsg || null,
        promo_code:   promoData?.code || null,
        client_total: typeof total === 'number' ? total : null,
        proof_path:   safeProof,
      },
    });

    if (error) {
      const f = friendly(error.message || '');
      if (f.status === 500) console.error('create-order error:', error);
      return NextResponse.json({ error: f.error, code: f.code }, { status: f.status });
    }

    const result = data as any;

    // Emails only for a newly created order (not for an idempotent retry)
    if (!result.idempotent) {
      const names = new Map(cart.map((i: any) => [i.sku, i.name]));
      const { data: lines } = await supabase
        .from('order_items').select('sku, quantity, price, size').eq('order_id', result.order_id);
      const emailOrder = {
        order_code:     result.order_code,
        customer_name:  orderForm.customer_name,
        contact_number: orderForm.contact_number,
        email:          orderForm.email || '',
        total_amount:   result.total,
        subtotal:       result.subtotal,
        shipping_fee:   result.shipping_fee,
        discount:       result.discount,
        payment_method: method?.label || methodType,
        region:         orderForm.region_label || '',
        courier:        orderForm.courier || '',
        address_full:   orderForm.address_full,
        gift_wrap:      !!giftWrap,
        gift_message:   giftMsg || '',
        items: (lines || []).map((l: any) => ({
          name: names.get(l.sku) || l.sku, sku: l.sku, quantity: l.quantity, price: Number(l.price), size: l.size,
        })),
      };
      // Awaited: Vercel can stop the function once the response is sent, which
      // would drop the emails. Neither email can fail the order.
      await Promise.all([
        orderForm.email ? sendOrderConfirmation(emailOrder).catch(e => console.error('Customer email failed:', e)) : null,
        sendAdminOrderAlert(emailOrder).catch(e => console.error('Admin email failed:', e)),
      ]);
    }

    // Analytics: purchases are recorded server-side only (amount taken from the saved order).
    if (!result?.idempotent) {
      supabase.rpc('track_purchase', {
        p_order_code: result.order_code,
        p_visitor_id: typeof analytics?.visitorId === 'string' ? analytics.visitorId : null,
        p_session_id: typeof analytics?.sessionId === 'string' ? analytics.sessionId : null,
      }).then(() => {}, () => {});
    }

    return NextResponse.json({ ok: true, order_code: result.order_code, total: result.total });
  } catch (err: any) {
    console.error('create-order error:', err);
    return NextResponse.json({ error: 'Could not place the order. Please try again.' }, { status: 500 });
  }
}
