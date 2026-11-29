DROP POLICY IF EXISTS orders_select              ON public.orders;
DROP POLICY IF EXISTS orders_insert              ON public.orders;
DROP POLICY IF EXISTS orders_public_insert       ON public.orders;
DROP POLICY IF EXISTS order_items_select         ON public.order_items;
DROP POLICY IF EXISTS order_items_insert         ON public.order_items;
DROP POLICY IF EXISTS order_items_public_insert  ON public.order_items;
DROP POLICY IF EXISTS payments_select            ON public.payments;
DROP POLICY IF EXISTS payments_insert            ON public.payments;
DROP POLICY IF EXISTS payments_public_insert     ON public.payments;
ALTER TABLE public.order_items ADD COLUMN IF NOT EXISTS size text;

DROP POLICY IF EXISTS payment_settings_open ON public.payment_settings;
CREATE POLICY payment_settings_public_read ON public.payment_settings FOR SELECT TO anon, authenticated USING (is_active = true);
CREATE POLICY payment_settings_admin_all ON public.payment_settings FOR ALL TO authenticated USING (public.is_admin()) WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS settings_admin_write ON public.settings;
CREATE POLICY settings_admin_all ON public.settings FOR ALL TO authenticated USING (public.is_admin()) WITH CHECK (public.is_admin());
DROP POLICY IF EXISTS pi_admin_write ON public.product_images;
CREATE POLICY pi_admin_all ON public.product_images FOR ALL TO authenticated USING (public.is_admin()) WITH CHECK (public.is_admin());

UPDATE storage.buckets SET public = false WHERE id = 'payment-proofs';
DROP POLICY IF EXISTS pp_all ON storage.objects;
DROP POLICY IF EXISTS pq_all ON storage.objects;
CREATE POLICY payment_qr_admin_write ON storage.objects FOR ALL TO authenticated
  USING (bucket_id = 'payment-qr' AND public.is_admin()) WITH CHECK (bucket_id = 'payment-qr' AND public.is_admin());
DROP POLICY IF EXISTS product_images_admin_upload ON storage.objects;
DROP POLICY IF EXISTS product_images_admin_update ON storage.objects;
DROP POLICY IF EXISTS product_images_admin_delete ON storage.objects;
CREATE POLICY product_images_admin_write ON storage.objects FOR ALL TO authenticated
  USING (bucket_id = 'product-images' AND public.is_admin()) WITH CHECK (bucket_id = 'product-images' AND public.is_admin());

ALTER FUNCTION public.fn_update_updated_at()             SET search_path = public;
ALTER FUNCTION public.generate_order_code()              SET search_path = public;
ALTER FUNCTION public.decrement_inventory(text, integer) SET search_path = public;
ALTER FUNCTION public.track_qr_scan(text)                SET search_path = public;
ALTER FUNCTION public.is_admin()                         SET search_path = public;
ALTER FUNCTION public.get_total_stock(text)              SET search_path = public;
ALTER FUNCTION public.get_product_with_stock(text)       SET search_path = public;
ALTER FUNCTION public.sync_inventory_from_sizes()        SET search_path = public;
ALTER FUNCTION public.auto_cancel_unpaid_orders()        SET search_path = public;
REVOKE EXECUTE ON FUNCTION public.decrement_inventory(text, integer) FROM PUBLIC, anon, authenticated;
GRANT  EXECUTE ON FUNCTION public.decrement_inventory(text, integer) TO service_role;
REVOKE EXECUTE ON FUNCTION public.is_admin() FROM PUBLIC, anon;
GRANT  EXECUTE ON FUNCTION public.is_admin() TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.create_order_secure(p jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_code        text    := upper(trim(p->>'order_code'));
  v_method      text    := lower(coalesce(p->>'payment_method','gcash'));
  v_region      text    := p->>'region_id';
  v_form        jsonb   := coalesce(p->'customer','{}'::jsonb);
  v_items       jsonb   := coalesce(p->'items','[]'::jsonb);
  v_gift        boolean := coalesce((p->>'gift_wrap')::boolean, false);
  v_promo_code  text    := nullif(upper(trim(p->>'promo_code')),'');
  v_client_total numeric := (p->>'client_total')::numeric;
  v_existing    record;
  v_item        jsonb;
  v_prod        record;
  v_qty         int;
  v_size        text;
  v_unit        numeric;
  v_subtotal    numeric := 0;
  v_count       int := 0;
  v_shipping    numeric;
  v_discount    numeric := 0;
  v_promo       record;
  v_total       numeric;
  v_order_id    uuid;
  v_has_sizes   boolean;
  v_lines       jsonb := '[]'::jsonb;
BEGIN
  SELECT id, order_code, total_amount INTO v_existing FROM orders WHERE order_code = v_code;
  IF FOUND THEN
    RETURN jsonb_build_object('ok', true, 'idempotent', true, 'order_code', v_existing.order_code, 'total', v_existing.total_amount);
  END IF;
  IF v_code IS NULL OR v_code !~ '^AST-[A-Z0-9]{8}$' THEN RAISE EXCEPTION 'INVALID_ORDER_CODE'; END IF;
  IF v_method NOT IN ('gcash','paymongo','cod','cop') THEN RAISE EXCEPTION 'INVALID_PAYMENT_METHOD'; END IF;
  IF coalesce(trim(v_form->>'customer_name'),'') = '' OR coalesce(trim(v_form->>'contact_number'),'') = ''
     OR coalesce(trim(v_form->>'address_full'),'') = '' THEN RAISE EXCEPTION 'MISSING_CUSTOMER_DETAILS'; END IF;
  IF jsonb_typeof(v_items) <> 'array' OR jsonb_array_length(v_items) = 0 THEN RAISE EXCEPTION 'EMPTY_CART'; END IF;

  FOR v_item IN SELECT * FROM jsonb_array_elements(v_items) LOOP
    v_qty  := (v_item->>'quantity')::int;
    v_size := nullif(trim(v_item->>'size'),'');
    IF v_qty IS NULL OR v_qty < 1 OR v_qty > 20 THEN RAISE EXCEPTION 'INVALID_QUANTITY:%', v_item->>'sku'; END IF;
    SELECT sku, name, price, compare_price INTO v_prod FROM products WHERE sku = v_item->>'sku' AND status = 'active';
    IF NOT FOUND THEN RAISE EXCEPTION 'PRODUCT_UNAVAILABLE:%', v_item->>'sku'; END IF;
    v_unit := CASE WHEN v_prod.compare_price IS NOT NULL AND v_prod.compare_price < v_prod.price THEN v_prod.compare_price ELSE v_prod.price END;
    v_subtotal := v_subtotal + v_unit * v_qty;
    v_count    := v_count + v_qty;
    v_lines    := v_lines || jsonb_build_object('sku', v_prod.sku, 'qty', v_qty, 'size', v_size, 'price', v_unit);
  END LOOP;

  IF v_method = 'cod' THEN v_shipping := 199 + greatest(0, v_count - 1) * 99;
  ELSIF v_method = 'cop' THEN v_shipping := 0;
  ELSE
    v_shipping := CASE v_region WHEN 'metro_manila' THEN 100 WHEN 'luzon' THEN 150 WHEN 'visayas' THEN 200
      WHEN 'mindanao' THEN 250 WHEN 'international' THEN 800 ELSE NULL END;
    IF v_shipping IS NULL THEN RAISE EXCEPTION 'INVALID_REGION'; END IF;
  END IF;

  IF v_promo_code IS NOT NULL THEN
    SELECT * INTO v_promo FROM promo_codes WHERE code = v_promo_code FOR UPDATE;
    IF NOT FOUND OR NOT v_promo.active
       OR (v_promo.expires_at IS NOT NULL AND v_promo.expires_at < now())
       OR (v_promo.min_order IS NOT NULL AND v_subtotal < v_promo.min_order)
       OR (v_promo.max_uses IS NOT NULL AND coalesce(v_promo.uses,0) >= v_promo.max_uses) THEN
      RAISE EXCEPTION 'PROMO_INVALID';
    END IF;
    v_discount := CASE v_promo.type WHEN 'percent' THEN round(v_subtotal * v_promo.value / 100)
      WHEN 'fixed' THEN least(v_promo.value, v_subtotal) WHEN 'free_shipping' THEN v_shipping ELSE 0 END;
    UPDATE promo_codes SET uses = coalesce(uses,0) + 1 WHERE id = v_promo.id;
  END IF;

  v_total := v_subtotal + v_shipping - v_discount + CASE WHEN v_gift THEN 50 ELSE 0 END;
  IF v_client_total IS NOT NULL AND abs(v_client_total - v_total) > 0.009 THEN RAISE EXCEPTION 'PRICE_CHANGED:%', v_total; END IF;

  INSERT INTO orders (order_code, customer_name, contact_number, email, address_full, barangay, notes, special_req,
      total_amount, subtotal, shipping_fee, discount, promo_code, gift_wrap, gift_message, region, courier,
      payment_method_type, payment_due_date, status)
  VALUES (v_code, trim(v_form->>'customer_name'), trim(v_form->>'contact_number'), nullif(trim(v_form->>'email'),''),
      trim(v_form->>'address_full'), nullif(v_form->>'barangay',''), nullif(v_form->>'notes',''), nullif(v_form->>'special_req',''),
      v_total, v_subtotal, v_shipping, v_discount, v_promo_code, v_gift, nullif(p->>'gift_message',''),
      coalesce(nullif(p->>'region_label',''), v_region), nullif(p->>'courier',''), v_method, NULL, 'pending')
  RETURNING id INTO v_order_id;

  FOR v_item IN SELECT * FROM jsonb_array_elements(v_lines) LOOP
    INSERT INTO order_items (order_id, sku, quantity, price, size)
    VALUES (v_order_id, v_item->>'sku', (v_item->>'qty')::int, (v_item->>'price')::numeric, v_item->>'size');
    SELECT EXISTS (SELECT 1 FROM size_inventory WHERE sku = v_item->>'sku') INTO v_has_sizes;
    IF v_has_sizes THEN
      UPDATE size_inventory SET quantity = quantity - (v_item->>'qty')::int, updated_at = now()
       WHERE sku = v_item->>'sku' AND size = coalesce(v_item->>'size','Free Size') AND quantity >= (v_item->>'qty')::int;
      IF NOT FOUND THEN RAISE EXCEPTION 'OUT_OF_STOCK:%:%', v_item->>'sku', coalesce(v_item->>'size','Free Size'); END IF;
    ELSE
      UPDATE inventory SET quantity = quantity - (v_item->>'qty')::int
       WHERE sku = v_item->>'sku' AND quantity >= (v_item->>'qty')::int;
      IF NOT FOUND THEN RAISE EXCEPTION 'OUT_OF_STOCK:%', v_item->>'sku'; END IF;
    END IF;
  END LOOP;

  INSERT INTO payments (order_id, payment_method, amount, status, payment_proof_url)
  VALUES (v_order_id, v_method, v_total, 'pending', nullif(p->>'proof_path',''));

  RETURN jsonb_build_object('ok', true, 'order_code', v_code, 'order_id', v_order_id,
    'subtotal', v_subtotal, 'shipping_fee', v_shipping, 'discount', v_discount, 'total', v_total);
END;
$$;
REVOKE ALL ON FUNCTION public.create_order_secure(jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.create_order_secure(jsonb) TO service_role;

CREATE OR REPLACE FUNCTION public.confirm_online_payment(p_order_code text, p_amount numeric, p_reference text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_order record;
BEGIN
  SELECT id, status, total_amount INTO v_order FROM orders WHERE order_code = upper(p_order_code) FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'reason', 'ORDER_NOT_FOUND'); END IF;
  IF v_order.status = 'paid' THEN RETURN jsonb_build_object('ok', true, 'already_paid', true); END IF;
  IF v_order.status <> 'pending' THEN RETURN jsonb_build_object('ok', false, 'reason', 'ORDER_NOT_PENDING'); END IF;
  IF p_amount IS NULL OR p_amount + 0.009 < v_order.total_amount THEN RETURN jsonb_build_object('ok', false, 'reason', 'AMOUNT_MISMATCH'); END IF;
  UPDATE orders   SET status = 'paid'     WHERE id = v_order.id;
  UPDATE payments SET status = 'verified' WHERE order_id = v_order.id;
  RETURN jsonb_build_object('ok', true, 'order_id', v_order.id, 'reference', p_reference);
END;
$$;
REVOKE ALL ON FUNCTION public.confirm_online_payment(text, numeric, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.confirm_online_payment(text, numeric, text) TO service_role;

CREATE OR REPLACE FUNCTION public.lookup_order(p_order_code text DEFAULT NULL, p_contact text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE v_contact text := lower(trim(p_contact));
BEGIN
  IF p_order_code IS NOT NULL AND trim(p_order_code) <> '' THEN
    RETURN (
      SELECT jsonb_build_object(
        'id', o.id, 'order_code', o.order_code, 'customer_name', o.customer_name,
        'contact_number', o.contact_number, 'address_full', o.address_full,
        'status', o.status, 'created_at', o.created_at, 'total_amount', o.total_amount,
        'subtotal', o.subtotal, 'shipping_fee', o.shipping_fee, 'discount', o.discount,
        'region', o.region, 'courier', o.courier, 'tracking_number', o.tracking_number,
        'tracking_courier', o.tracking_courier, 'gift_wrap', o.gift_wrap,
        'order_items', coalesce((SELECT jsonb_agg(jsonb_build_object('sku', i.sku, 'quantity', i.quantity,
              'price', i.price, 'size', i.size, 'products', jsonb_build_object('name', pr.name, 'image_url', pr.image_url)))
            FROM order_items i LEFT JOIN products pr ON pr.sku = i.sku WHERE i.order_id = o.id), '[]'::jsonb),
        'payments', coalesce((SELECT jsonb_agg(jsonb_build_object('payment_method', pm.payment_method, 'status', pm.status))
            FROM payments pm WHERE pm.order_id = o.id), '[]'::jsonb))
      FROM orders o WHERE o.order_code = upper(trim(p_order_code)));
  END IF;
  IF v_contact IS NULL OR length(v_contact) < 7 THEN RETURN '[]'::jsonb; END IF;
  RETURN coalesce((
    SELECT jsonb_agg(jsonb_build_object(
      'id', o.id, 'order_code', left(o.order_code, 8) || '••••',
      'customer_name', split_part(o.customer_name, ' ', 1) || ' •••',
      'contact_number', '•••••••' || right(o.contact_number, 4),
      'address_full', 'Hidden for privacy — use your full order code to see delivery details',
      'status', o.status, 'created_at', o.created_at, 'total_amount', o.total_amount,
      'subtotal', o.subtotal, 'shipping_fee', o.shipping_fee, 'discount', o.discount,
      'courier', o.courier, 'tracking_courier', o.tracking_courier,
      'order_items', coalesce((SELECT jsonb_agg(jsonb_build_object('sku', i.sku, 'quantity', i.quantity,
            'price', i.price, 'size', i.size, 'products', jsonb_build_object('name', pr.name)))
          FROM order_items i LEFT JOIN products pr ON pr.sku = i.sku WHERE i.order_id = o.id), '[]'::jsonb),
      'payments', coalesce((SELECT jsonb_agg(jsonb_build_object('payment_method', pm.payment_method, 'status', pm.status))
          FROM payments pm WHERE pm.order_id = o.id), '[]'::jsonb)
    ) ORDER BY o.created_at DESC)
    FROM orders o
    WHERE (position('@' in v_contact) > 0 AND lower(o.email) = v_contact)
       OR (position('@' in v_contact) = 0 AND length(regexp_replace(v_contact, '\D', '', 'g')) >= 7
           AND regexp_replace(o.contact_number, '\D', '', 'g') = regexp_replace(v_contact, '\D', '', 'g'))), '[]'::jsonb);
END;
$$;
REVOKE ALL ON FUNCTION public.lookup_order(text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.lookup_order(text, text) TO service_role;;
