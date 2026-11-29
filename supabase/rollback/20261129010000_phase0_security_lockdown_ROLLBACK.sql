-- ROLLBACK for 20261129010000_phase0_security_lockdown.sql
-- Restores the pre-Phase-0 policies, grants and bucket visibility exactly as in
-- 20261129000000_baseline_production_schema.sql / _storage.sql.
-- Deletes NO data. order_items.size is kept (dropping it would lose sizes on new orders).
-- Run ONLY after redeploying the previous Vercel build (old code needs the open policies).

BEGIN;

-- orders / order_items / payments: anon read + insert
CREATE POLICY orders_select ON public.orders FOR SELECT TO authenticated, anon USING (true);
CREATE POLICY orders_insert ON public.orders FOR INSERT TO authenticated, anon WITH CHECK (true);
CREATE POLICY orders_public_insert ON public.orders FOR INSERT TO authenticated, anon WITH CHECK (true);
CREATE POLICY order_items_select ON public.order_items FOR SELECT TO authenticated, anon USING (true);
CREATE POLICY order_items_insert ON public.order_items FOR INSERT TO authenticated, anon WITH CHECK (true);
CREATE POLICY order_items_public_insert ON public.order_items FOR INSERT TO authenticated, anon WITH CHECK (true);
CREATE POLICY payments_select ON public.payments FOR SELECT TO authenticated, anon USING (true);
CREATE POLICY payments_insert ON public.payments FOR INSERT TO authenticated, anon WITH CHECK (true);
CREATE POLICY payments_public_insert ON public.payments FOR INSERT TO authenticated, anon WITH CHECK (true);

-- payment_settings
DROP POLICY IF EXISTS payment_settings_public_read ON public.payment_settings;
DROP POLICY IF EXISTS payment_settings_admin_all ON public.payment_settings;
CREATE POLICY payment_settings_open ON public.payment_settings USING (true) WITH CHECK (true);

-- settings / product_images
DROP POLICY IF EXISTS settings_admin_all ON public.settings;
CREATE POLICY settings_admin_write ON public.settings USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS pi_admin_all ON public.product_images;
CREATE POLICY pi_admin_write ON public.product_images USING (true) WITH CHECK (true);

-- storage
UPDATE storage.buckets SET public = true WHERE id = 'payment-proofs';
DROP POLICY IF EXISTS payment_qr_admin_write ON storage.objects;
DROP POLICY IF EXISTS product_images_admin_write ON storage.objects;
CREATE POLICY pp_all ON storage.objects FOR ALL TO public USING (bucket_id = 'payment-proofs') WITH CHECK (bucket_id = 'payment-proofs');
CREATE POLICY pq_all ON storage.objects FOR ALL TO public USING (bucket_id = 'payment-qr') WITH CHECK (bucket_id = 'payment-qr');
CREATE POLICY product_images_admin_delete ON storage.objects FOR DELETE TO authenticated USING (bucket_id = 'product-images');
CREATE POLICY product_images_admin_update ON storage.objects FOR UPDATE TO anon, authenticated USING (bucket_id = 'product-images') WITH CHECK (bucket_id = 'product-images');
CREATE POLICY product_images_admin_upload ON storage.objects FOR INSERT TO anon, authenticated WITH CHECK (bucket_id = 'product-images');

-- function grants
GRANT EXECUTE ON FUNCTION public.decrement_inventory(text, integer) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.is_admin() TO anon;

-- new server-only functions (unused by the old build)
DROP FUNCTION IF EXISTS public.create_order_secure(jsonb);
DROP FUNCTION IF EXISTS public.confirm_online_payment(text, numeric, text);
DROP FUNCTION IF EXISTS public.lookup_order(text, text);

-- search_path pins on existing functions are left in place: harmless, and safer.

COMMIT;
