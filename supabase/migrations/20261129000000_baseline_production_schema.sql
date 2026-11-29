SET statement_timeout = 0;

SET lock_timeout = 0;

SET idle_in_transaction_session_timeout = 0;

SET client_encoding = 'UTF8';

SET standard_conforming_strings = on;

SELECT pg_catalog.set_config('search_path', '', false);

SET check_function_bodies = false;

SET xmloption = content;

SET client_min_messages = warning;

SET row_security = off;

COMMENT ON SCHEMA "public" IS 'standard public schema';

CREATE EXTENSION IF NOT EXISTS "pg_stat_statements" WITH SCHEMA "extensions";

CREATE EXTENSION IF NOT EXISTS "pgcrypto" WITH SCHEMA "extensions";

CREATE EXTENSION IF NOT EXISTS "supabase_vault" WITH SCHEMA "vault";

CREATE EXTENSION IF NOT EXISTS "uuid-ossp" WITH SCHEMA "extensions";

CREATE OR REPLACE FUNCTION "public"."auto_cancel_unpaid_orders"() RETURNS integer
    LANGUAGE "plpgsql"
    AS $$
DECLARE cancelled_count INTEGER;
BEGIN
  WITH cancelled AS (
    UPDATE orders SET status = 'cancelled'
    WHERE status = 'pending'
      AND payment_method_type NOT IN ('cod', 'cop')
      AND created_at < now() - INTERVAL '24 hours'
    RETURNING id
  )
  SELECT count(*) INTO cancelled_count FROM cancelled;
  RETURN cancelled_count;
END;
$$;

ALTER FUNCTION "public"."auto_cancel_unpaid_orders"() OWNER TO "postgres";

CREATE OR REPLACE FUNCTION "public"."decrement_inventory"("p_sku" "text", "p_qty" integer) RETURNS "void"
    LANGUAGE "plpgsql" SECURITY DEFINER
    AS $$
BEGIN
  UPDATE inventory SET quantity = quantity - p_qty
  WHERE sku = p_sku AND quantity >= p_qty;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Insufficient stock for SKU: %', p_sku;
  END IF;
END;
$$;

ALTER FUNCTION "public"."decrement_inventory"("p_sku" "text", "p_qty" integer) OWNER TO "postgres";

CREATE OR REPLACE FUNCTION "public"."fn_update_updated_at"() RETURNS "trigger"
    LANGUAGE "plpgsql"
    AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$;

ALTER FUNCTION "public"."fn_update_updated_at"() OWNER TO "postgres";

CREATE OR REPLACE FUNCTION "public"."generate_order_code"() RETURNS "text"
    LANGUAGE "plpgsql"
    AS $$
DECLARE
  chars TEXT := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  result TEXT := 'AST-';
  i INT;
BEGIN
  FOR i IN 1..8 LOOP
    result := result || substr(chars, floor(random()*length(chars)+1)::int, 1);
  END LOOP;
  RETURN result;
END;
$$;

ALTER FUNCTION "public"."generate_order_code"() OWNER TO "postgres";

CREATE OR REPLACE FUNCTION "public"."get_product_with_stock"("p_sku" "text") RETURNS TABLE("id" "uuid", "sku" "text", "name" "text", "description" "text", "price" numeric, "compare_price" numeric, "currency" "text", "image_url" "text", "category" "text", "status" "text", "quantity" integer)
    LANGUAGE "plpgsql"
    AS $$
BEGIN
  RETURN QUERY
  SELECT 
    p.id, p.sku, p.name, p.description,
    p.price, p.compare_price, p.currency,
    p.image_url, p.category, p.status,
    COALESCE(inv.quantity, 0)::INTEGER
  FROM products p
  LEFT JOIN inventory inv ON p.sku = inv.sku
  WHERE p.sku = p_sku AND p.status = 'active';
END;
$$;

ALTER FUNCTION "public"."get_product_with_stock"("p_sku" "text") OWNER TO "postgres";

CREATE OR REPLACE FUNCTION "public"."get_total_stock"("p_sku" "text") RETURNS integer
    LANGUAGE "plpgsql" SECURITY DEFINER
    AS $$
DECLARE
  size_total INTEGER;
  inv_total  INTEGER;
BEGIN
  SELECT COALESCE(SUM(quantity), 0) INTO size_total
  FROM size_inventory WHERE sku = p_sku;
  
  IF size_total > 0 THEN
    RETURN size_total;
  END IF;
  
  SELECT COALESCE(quantity, 0) INTO inv_total
  FROM inventory WHERE sku = p_sku;
  
  RETURN inv_total;
END;
$$;

ALTER FUNCTION "public"."get_total_stock"("p_sku" "text") OWNER TO "postgres";

CREATE OR REPLACE FUNCTION "public"."is_admin"() RETURNS boolean
    LANGUAGE "plpgsql" SECURITY DEFINER
    AS $$
BEGIN RETURN EXISTS (SELECT 1 FROM admin_profiles WHERE id = auth.uid()); END;
$$;

ALTER FUNCTION "public"."is_admin"() OWNER TO "postgres";

CREATE OR REPLACE FUNCTION "public"."sync_inventory_from_sizes"() RETURNS "trigger"
    LANGUAGE "plpgsql"
    AS $$
BEGIN
  INSERT INTO inventory (sku, quantity)
  VALUES (COALESCE(NEW.sku, OLD.sku), 0)
  ON CONFLICT (sku) DO NOTHING;
  
  UPDATE inventory
  SET quantity = (
    SELECT COALESCE(SUM(quantity), 0)
    FROM size_inventory
    WHERE sku = COALESCE(NEW.sku, OLD.sku)
  )
  WHERE sku = COALESCE(NEW.sku, OLD.sku);
  
  RETURN NEW;
END;
$$;

ALTER FUNCTION "public"."sync_inventory_from_sizes"() OWNER TO "postgres";

CREATE OR REPLACE FUNCTION "public"."track_qr_scan"("p_sku" "text") RETURNS "void"
    LANGUAGE "plpgsql" SECURITY DEFINER
    AS $$
BEGIN
  UPDATE qr_links SET scans = scans + 1, last_scanned = NOW()
  WHERE sku = p_sku;
END;
$$;

ALTER FUNCTION "public"."track_qr_scan"("p_sku" "text") OWNER TO "postgres";

SET default_tablespace = '';

SET default_table_access_method = "heap";

CREATE TABLE IF NOT EXISTS "public"."admin_profiles" (
    "id" "uuid" NOT NULL,
    "email" "text" NOT NULL,
    "role" "text" DEFAULT 'admin'::"text",
    "created_at" timestamp with time zone DEFAULT "now"()
);

ALTER TABLE "public"."admin_profiles" OWNER TO "postgres";

CREATE TABLE IF NOT EXISTS "public"."inventory" (
    "id" "uuid" DEFAULT "extensions"."uuid_generate_v4"() NOT NULL,
    "sku" "text",
    "quantity" integer DEFAULT 0 NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"(),
    CONSTRAINT "inventory_quantity_check" CHECK (("quantity" >= 0))
);

ALTER TABLE "public"."inventory" OWNER TO "postgres";

CREATE TABLE IF NOT EXISTS "public"."order_items" (
    "id" "uuid" DEFAULT "extensions"."uuid_generate_v4"() NOT NULL,
    "order_id" "uuid",
    "sku" "text",
    "quantity" integer DEFAULT 1 NOT NULL,
    "price" numeric(10,2) NOT NULL
);

ALTER TABLE "public"."order_items" OWNER TO "postgres";

CREATE TABLE IF NOT EXISTS "public"."orders" (
    "id" "uuid" DEFAULT "extensions"."uuid_generate_v4"() NOT NULL,
    "order_code" "text" NOT NULL,
    "customer_name" "text" NOT NULL,
    "contact_number" "text" NOT NULL,
    "email" "text",
    "address_full" "text" NOT NULL,
    "notes" "text",
    "total_amount" numeric(10,2) DEFAULT 0 NOT NULL,
    "status" "text" DEFAULT 'pending'::"text",
    "created_at" timestamp with time zone DEFAULT "now"(),
    "region" "text",
    "shipping_fee" numeric(10,2) DEFAULT 0,
    "subtotal" numeric(10,2) DEFAULT 0,
    "courier" "text",
    "promo_code" "text",
    "discount" numeric(10,2) DEFAULT 0,
    "gift_wrap" boolean DEFAULT false,
    "gift_message" "text",
    "payment_due_date" timestamp with time zone,
    "payment_method_type" "text",
    "special_req" "text",
    "barangay" "text",
    "tracking_number" "text",
    "tracking_courier" "text",
    CONSTRAINT "orders_status_check" CHECK (("status" = ANY (ARRAY['pending'::"text", 'paid'::"text", 'shipped'::"text", 'cancelled'::"text"])))
);

ALTER TABLE "public"."orders" OWNER TO "postgres";

CREATE TABLE IF NOT EXISTS "public"."payment_qr_codes" (
    "id" "uuid" DEFAULT "extensions"."uuid_generate_v4"() NOT NULL,
    "type" "text" NOT NULL,
    "label" "text" NOT NULL,
    "account_name" "text",
    "account_number" "text",
    "qr_url" "text",
    "instructions" "text",
    "active" boolean DEFAULT true,
    "sort_order" integer DEFAULT 0,
    "created_at" timestamp with time zone DEFAULT "now"()
);

ALTER TABLE "public"."payment_qr_codes" OWNER TO "postgres";

CREATE TABLE IF NOT EXISTS "public"."payment_settings" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "label" "text" DEFAULT 'Payment QR'::"text",
    "qr_image_url" "text",
    "is_active" boolean DEFAULT true,
    "sort_order" integer DEFAULT 0,
    "created_at" timestamp with time zone DEFAULT "now"()
);

ALTER TABLE "public"."payment_settings" OWNER TO "postgres";

CREATE TABLE IF NOT EXISTS "public"."payments" (
    "id" "uuid" DEFAULT "extensions"."uuid_generate_v4"() NOT NULL,
    "order_id" "uuid",
    "payment_method" "text" NOT NULL,
    "payment_proof_url" "text",
    "status" "text" DEFAULT 'pending'::"text",
    "created_at" timestamp with time zone DEFAULT "now"(),
    "amount" numeric(10,2) DEFAULT 0,
    CONSTRAINT "payments_status_check" CHECK (("status" = ANY (ARRAY['pending'::"text", 'verified'::"text", 'rejected'::"text"])))
);

ALTER TABLE "public"."payments" OWNER TO "postgres";

CREATE TABLE IF NOT EXISTS "public"."product_images" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "sku" "text" NOT NULL,
    "image_url" "text" NOT NULL,
    "sort_order" integer DEFAULT 0,
    "created_at" timestamp with time zone DEFAULT "now"()
);

ALTER TABLE "public"."product_images" OWNER TO "postgres";

CREATE TABLE IF NOT EXISTS "public"."products" (
    "id" "uuid" DEFAULT "extensions"."uuid_generate_v4"() NOT NULL,
    "sku" "text" NOT NULL,
    "name" "text" NOT NULL,
    "description" "text",
    "price" numeric(10,2) DEFAULT 0 NOT NULL,
    "currency" "text" DEFAULT 'PHP'::"text",
    "image_url" "text",
    "category" "text",
    "status" "text" DEFAULT 'active'::"text",
    "created_at" timestamp with time zone DEFAULT "now"(),
    "updated_at" timestamp with time zone DEFAULT "now"(),
    "sizes" "text"[] DEFAULT ARRAY[]::"text"[],
    "compare_price" numeric(10,2) DEFAULT NULL::numeric,
    "cost_price" numeric(10,2) DEFAULT NULL::numeric,
    "video_url" "text",
    CONSTRAINT "products_status_check" CHECK (("status" = ANY (ARRAY['active'::"text", 'inactive'::"text"])))
);

ALTER TABLE "public"."products" OWNER TO "postgres";

CREATE TABLE IF NOT EXISTS "public"."promo_codes" (
    "id" "uuid" DEFAULT "extensions"."uuid_generate_v4"() NOT NULL,
    "code" "text" NOT NULL,
    "type" "text" NOT NULL,
    "value" numeric(10,2) DEFAULT 0 NOT NULL,
    "min_order" numeric(10,2) DEFAULT 0,
    "max_uses" integer,
    "uses" integer DEFAULT 0,
    "active" boolean DEFAULT true,
    "expires_at" timestamp with time zone,
    "created_at" timestamp with time zone DEFAULT "now"(),
    CONSTRAINT "promo_codes_type_check" CHECK (("type" = ANY (ARRAY['percent'::"text", 'fixed'::"text", 'free_shipping'::"text"])))
);

ALTER TABLE "public"."promo_codes" OWNER TO "postgres";

CREATE TABLE IF NOT EXISTS "public"."qr_links" (
    "id" "uuid" DEFAULT "extensions"."uuid_generate_v4"() NOT NULL,
    "sku" "text",
    "qr_url" "text" NOT NULL,
    "scans" integer DEFAULT 0,
    "last_scanned" timestamp with time zone
);

ALTER TABLE "public"."qr_links" OWNER TO "postgres";

CREATE TABLE IF NOT EXISTS "public"."reviews" (
    "id" "uuid" DEFAULT "extensions"."uuid_generate_v4"() NOT NULL,
    "sku" "text",
    "customer_name" "text" NOT NULL,
    "rating" integer NOT NULL,
    "comment" "text",
    "verified" boolean DEFAULT false,
    "created_at" timestamp with time zone DEFAULT "now"(),
    CONSTRAINT "reviews_rating_check" CHECK ((("rating" >= 1) AND ("rating" <= 5)))
);

ALTER TABLE "public"."reviews" OWNER TO "postgres";

CREATE TABLE IF NOT EXISTS "public"."settings" (
    "key" "text" NOT NULL,
    "value" "jsonb" NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"()
);

ALTER TABLE "public"."settings" OWNER TO "postgres";

CREATE TABLE IF NOT EXISTS "public"."size_inventory" (
    "id" "uuid" DEFAULT "extensions"."uuid_generate_v4"() NOT NULL,
    "sku" "text",
    "size" "text" NOT NULL,
    "quantity" integer DEFAULT 0 NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"(),
    CONSTRAINT "size_inventory_quantity_check" CHECK (("quantity" >= 0))
);

ALTER TABLE "public"."size_inventory" OWNER TO "postgres";

ALTER TABLE ONLY "public"."admin_profiles"
    ADD CONSTRAINT "admin_profiles_pkey" PRIMARY KEY ("id");

ALTER TABLE ONLY "public"."inventory"
    ADD CONSTRAINT "inventory_pkey" PRIMARY KEY ("id");

ALTER TABLE ONLY "public"."order_items"
    ADD CONSTRAINT "order_items_pkey" PRIMARY KEY ("id");

ALTER TABLE ONLY "public"."orders"
    ADD CONSTRAINT "orders_order_code_key" UNIQUE ("order_code");

ALTER TABLE ONLY "public"."orders"
    ADD CONSTRAINT "orders_pkey" PRIMARY KEY ("id");

ALTER TABLE ONLY "public"."payment_qr_codes"
    ADD CONSTRAINT "payment_qr_codes_pkey" PRIMARY KEY ("id");

ALTER TABLE ONLY "public"."payment_settings"
    ADD CONSTRAINT "payment_settings_pkey" PRIMARY KEY ("id");

ALTER TABLE ONLY "public"."payments"
    ADD CONSTRAINT "payments_pkey" PRIMARY KEY ("id");

ALTER TABLE ONLY "public"."product_images"
    ADD CONSTRAINT "product_images_pkey" PRIMARY KEY ("id");

ALTER TABLE ONLY "public"."products"
    ADD CONSTRAINT "products_pkey" PRIMARY KEY ("id");

ALTER TABLE ONLY "public"."products"
    ADD CONSTRAINT "products_sku_key" UNIQUE ("sku");

ALTER TABLE ONLY "public"."promo_codes"
    ADD CONSTRAINT "promo_codes_code_key" UNIQUE ("code");

ALTER TABLE ONLY "public"."promo_codes"
    ADD CONSTRAINT "promo_codes_pkey" PRIMARY KEY ("id");

ALTER TABLE ONLY "public"."qr_links"
    ADD CONSTRAINT "qr_links_pkey" PRIMARY KEY ("id");

ALTER TABLE ONLY "public"."reviews"
    ADD CONSTRAINT "reviews_pkey" PRIMARY KEY ("id");

ALTER TABLE ONLY "public"."settings"
    ADD CONSTRAINT "settings_pkey" PRIMARY KEY ("key");

ALTER TABLE ONLY "public"."size_inventory"
    ADD CONSTRAINT "size_inventory_pkey" PRIMARY KEY ("id");

ALTER TABLE ONLY "public"."size_inventory"
    ADD CONSTRAINT "size_inventory_sku_size_key" UNIQUE ("sku", "size");

CREATE UNIQUE INDEX "idx_inventory_sku_unique" ON "public"."inventory" USING "btree" ("sku");

CREATE INDEX "idx_order_items_order_id" ON "public"."order_items" USING "btree" ("order_id");

CREATE INDEX "idx_orders_code" ON "public"."orders" USING "btree" ("order_code");

CREATE INDEX "idx_orders_status" ON "public"."orders" USING "btree" ("status");

CREATE INDEX "idx_payments_order_id" ON "public"."payments" USING "btree" ("order_id");

CREATE INDEX "idx_products_sku" ON "public"."products" USING "btree" ("sku");

CREATE INDEX "idx_products_status" ON "public"."products" USING "btree" ("status");

CREATE UNIQUE INDEX "idx_qr_links_sku" ON "public"."qr_links" USING "btree" ("sku");

CREATE INDEX "idx_reviews_sku" ON "public"."reviews" USING "btree" ("sku");

CREATE INDEX "idx_size_inventory_sku" ON "public"."size_inventory" USING "btree" ("sku");

CREATE OR REPLACE TRIGGER "trg_inventory_updated" BEFORE UPDATE ON "public"."inventory" FOR EACH ROW EXECUTE FUNCTION "public"."fn_update_updated_at"();

CREATE OR REPLACE TRIGGER "trg_products_updated" BEFORE UPDATE ON "public"."products" FOR EACH ROW EXECUTE FUNCTION "public"."fn_update_updated_at"();

CREATE OR REPLACE TRIGGER "trg_sync_inventory" AFTER INSERT OR DELETE OR UPDATE ON "public"."size_inventory" FOR EACH ROW EXECUTE FUNCTION "public"."sync_inventory_from_sizes"();

ALTER TABLE ONLY "public"."admin_profiles"
    ADD CONSTRAINT "admin_profiles_id_fkey" FOREIGN KEY ("id") REFERENCES "auth"."users"("id") ON DELETE CASCADE;

ALTER TABLE ONLY "public"."inventory"
    ADD CONSTRAINT "inventory_sku_fkey" FOREIGN KEY ("sku") REFERENCES "public"."products"("sku") ON DELETE CASCADE;

ALTER TABLE ONLY "public"."order_items"
    ADD CONSTRAINT "order_items_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "public"."orders"("id") ON DELETE CASCADE;

ALTER TABLE ONLY "public"."order_items"
    ADD CONSTRAINT "order_items_sku_fkey" FOREIGN KEY ("sku") REFERENCES "public"."products"("sku");

ALTER TABLE ONLY "public"."payments"
    ADD CONSTRAINT "payments_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "public"."orders"("id") ON DELETE CASCADE;

ALTER TABLE ONLY "public"."product_images"
    ADD CONSTRAINT "product_images_sku_fkey" FOREIGN KEY ("sku") REFERENCES "public"."products"("sku") ON DELETE CASCADE;

ALTER TABLE ONLY "public"."qr_links"
    ADD CONSTRAINT "qr_links_sku_fkey" FOREIGN KEY ("sku") REFERENCES "public"."products"("sku") ON DELETE CASCADE;

ALTER TABLE ONLY "public"."reviews"
    ADD CONSTRAINT "reviews_sku_fkey" FOREIGN KEY ("sku") REFERENCES "public"."products"("sku") ON DELETE CASCADE;

ALTER TABLE ONLY "public"."size_inventory"
    ADD CONSTRAINT "size_inventory_sku_fkey" FOREIGN KEY ("sku") REFERENCES "public"."products"("sku") ON DELETE CASCADE;

ALTER TABLE "public"."admin_profiles" ENABLE ROW LEVEL SECURITY;

CREATE POLICY "admin_profiles_self" ON "public"."admin_profiles" FOR SELECT TO "authenticated" USING (("id" = "auth"."uid"()));

ALTER TABLE "public"."inventory" ENABLE ROW LEVEL SECURITY;

CREATE POLICY "inventory_admin_insert" ON "public"."inventory" FOR INSERT TO "authenticated" WITH CHECK ("public"."is_admin"());

CREATE POLICY "inventory_admin_update" ON "public"."inventory" FOR UPDATE TO "authenticated" USING ("public"."is_admin"()) WITH CHECK ("public"."is_admin"());

CREATE POLICY "inventory_public_read" ON "public"."inventory" FOR SELECT TO "authenticated", "anon" USING (true);

ALTER TABLE "public"."order_items" ENABLE ROW LEVEL SECURITY;

CREATE POLICY "order_items_admin_all" ON "public"."order_items" TO "authenticated" USING ("public"."is_admin"()) WITH CHECK ("public"."is_admin"());

CREATE POLICY "order_items_insert" ON "public"."order_items" FOR INSERT TO "authenticated", "anon" WITH CHECK (true);

CREATE POLICY "order_items_public_insert" ON "public"."order_items" FOR INSERT TO "authenticated", "anon" WITH CHECK (true);

CREATE POLICY "order_items_select" ON "public"."order_items" FOR SELECT TO "authenticated", "anon" USING (true);

ALTER TABLE "public"."orders" ENABLE ROW LEVEL SECURITY;

CREATE POLICY "orders_admin_all" ON "public"."orders" TO "authenticated" USING ("public"."is_admin"()) WITH CHECK ("public"."is_admin"());

CREATE POLICY "orders_insert" ON "public"."orders" FOR INSERT TO "authenticated", "anon" WITH CHECK (true);

CREATE POLICY "orders_public_insert" ON "public"."orders" FOR INSERT TO "authenticated", "anon" WITH CHECK (true);

CREATE POLICY "orders_select" ON "public"."orders" FOR SELECT TO "authenticated", "anon" USING (true);

ALTER TABLE "public"."payment_qr_codes" ENABLE ROW LEVEL SECURITY;

ALTER TABLE "public"."payment_settings" ENABLE ROW LEVEL SECURITY;

CREATE POLICY "payment_settings_open" ON "public"."payment_settings" USING (true) WITH CHECK (true);

ALTER TABLE "public"."payments" ENABLE ROW LEVEL SECURITY;

CREATE POLICY "payments_admin_all" ON "public"."payments" TO "authenticated" USING ("public"."is_admin"()) WITH CHECK ("public"."is_admin"());

CREATE POLICY "payments_insert" ON "public"."payments" FOR INSERT TO "authenticated", "anon" WITH CHECK (true);

CREATE POLICY "payments_public_insert" ON "public"."payments" FOR INSERT TO "authenticated", "anon" WITH CHECK (true);

CREATE POLICY "payments_select" ON "public"."payments" FOR SELECT TO "authenticated", "anon" USING (true);

CREATE POLICY "pi_admin_write" ON "public"."product_images" USING (true) WITH CHECK (true);

CREATE POLICY "pi_public_read" ON "public"."product_images" FOR SELECT USING (true);

CREATE POLICY "pqr_admin" ON "public"."payment_qr_codes" TO "authenticated" USING ("public"."is_admin"()) WITH CHECK ("public"."is_admin"());

CREATE POLICY "pqr_public" ON "public"."payment_qr_codes" FOR SELECT TO "authenticated", "anon" USING (("active" = true));

ALTER TABLE "public"."product_images" ENABLE ROW LEVEL SECURITY;

ALTER TABLE "public"."products" ENABLE ROW LEVEL SECURITY;

CREATE POLICY "products_admin_delete" ON "public"."products" FOR DELETE TO "authenticated" USING ("public"."is_admin"());

CREATE POLICY "products_admin_insert" ON "public"."products" FOR INSERT TO "authenticated" WITH CHECK ("public"."is_admin"());

CREATE POLICY "products_admin_select" ON "public"."products" FOR SELECT TO "authenticated" USING ("public"."is_admin"());

CREATE POLICY "products_admin_update" ON "public"."products" FOR UPDATE TO "authenticated" USING ("public"."is_admin"()) WITH CHECK ("public"."is_admin"());

CREATE POLICY "products_public_read" ON "public"."products" FOR SELECT TO "authenticated", "anon" USING (("status" = 'active'::"text"));

CREATE POLICY "promo_admin_all" ON "public"."promo_codes" TO "authenticated" USING ("public"."is_admin"()) WITH CHECK ("public"."is_admin"());

ALTER TABLE "public"."promo_codes" ENABLE ROW LEVEL SECURITY;

CREATE POLICY "promo_public_read" ON "public"."promo_codes" FOR SELECT TO "authenticated", "anon" USING (("active" = true));

CREATE POLICY "qr_admin_all" ON "public"."qr_links" TO "authenticated" USING ("public"."is_admin"()) WITH CHECK ("public"."is_admin"());

ALTER TABLE "public"."qr_links" ENABLE ROW LEVEL SECURITY;

CREATE POLICY "qr_public_read" ON "public"."qr_links" FOR SELECT TO "authenticated", "anon" USING (true);

ALTER TABLE "public"."reviews" ENABLE ROW LEVEL SECURITY;

CREATE POLICY "reviews_admin_all" ON "public"."reviews" TO "authenticated" USING ("public"."is_admin"()) WITH CHECK ("public"."is_admin"());

CREATE POLICY "reviews_public_insert" ON "public"."reviews" FOR INSERT TO "authenticated", "anon" WITH CHECK (true);

CREATE POLICY "reviews_public_read" ON "public"."reviews" FOR SELECT TO "authenticated", "anon" USING (("verified" = true));

ALTER TABLE "public"."settings" ENABLE ROW LEVEL SECURITY;

CREATE POLICY "settings_admin_write" ON "public"."settings" USING (true) WITH CHECK (true);

CREATE POLICY "settings_public_read" ON "public"."settings" FOR SELECT USING (true);

CREATE POLICY "size_inv_admin_all" ON "public"."size_inventory" TO "authenticated" USING ("public"."is_admin"()) WITH CHECK ("public"."is_admin"());

CREATE POLICY "size_inv_public_read" ON "public"."size_inventory" FOR SELECT TO "authenticated", "anon" USING (true);

ALTER TABLE "public"."size_inventory" ENABLE ROW LEVEL SECURITY;

ALTER PUBLICATION "supabase_realtime" OWNER TO "postgres";

GRANT USAGE ON SCHEMA "public" TO "postgres";

GRANT USAGE ON SCHEMA "public" TO "anon";

GRANT USAGE ON SCHEMA "public" TO "authenticated";

GRANT USAGE ON SCHEMA "public" TO "service_role";

GRANT ALL ON FUNCTION "public"."auto_cancel_unpaid_orders"() TO "anon";

GRANT ALL ON FUNCTION "public"."auto_cancel_unpaid_orders"() TO "authenticated";

GRANT ALL ON FUNCTION "public"."auto_cancel_unpaid_orders"() TO "service_role";

GRANT ALL ON FUNCTION "public"."decrement_inventory"("p_sku" "text", "p_qty" integer) TO "anon";

GRANT ALL ON FUNCTION "public"."decrement_inventory"("p_sku" "text", "p_qty" integer) TO "authenticated";

GRANT ALL ON FUNCTION "public"."decrement_inventory"("p_sku" "text", "p_qty" integer) TO "service_role";

GRANT ALL ON FUNCTION "public"."fn_update_updated_at"() TO "anon";

GRANT ALL ON FUNCTION "public"."fn_update_updated_at"() TO "authenticated";

GRANT ALL ON FUNCTION "public"."fn_update_updated_at"() TO "service_role";

GRANT ALL ON FUNCTION "public"."generate_order_code"() TO "anon";

GRANT ALL ON FUNCTION "public"."generate_order_code"() TO "authenticated";

GRANT ALL ON FUNCTION "public"."generate_order_code"() TO "service_role";

GRANT ALL ON FUNCTION "public"."get_product_with_stock"("p_sku" "text") TO "anon";

GRANT ALL ON FUNCTION "public"."get_product_with_stock"("p_sku" "text") TO "authenticated";

GRANT ALL ON FUNCTION "public"."get_product_with_stock"("p_sku" "text") TO "service_role";

GRANT ALL ON FUNCTION "public"."get_total_stock"("p_sku" "text") TO "anon";

GRANT ALL ON FUNCTION "public"."get_total_stock"("p_sku" "text") TO "authenticated";

GRANT ALL ON FUNCTION "public"."get_total_stock"("p_sku" "text") TO "service_role";

GRANT ALL ON FUNCTION "public"."is_admin"() TO "anon";

GRANT ALL ON FUNCTION "public"."is_admin"() TO "authenticated";

GRANT ALL ON FUNCTION "public"."is_admin"() TO "service_role";

GRANT ALL ON FUNCTION "public"."sync_inventory_from_sizes"() TO "anon";

GRANT ALL ON FUNCTION "public"."sync_inventory_from_sizes"() TO "authenticated";

GRANT ALL ON FUNCTION "public"."sync_inventory_from_sizes"() TO "service_role";

GRANT ALL ON FUNCTION "public"."track_qr_scan"("p_sku" "text") TO "anon";

GRANT ALL ON FUNCTION "public"."track_qr_scan"("p_sku" "text") TO "authenticated";

GRANT ALL ON FUNCTION "public"."track_qr_scan"("p_sku" "text") TO "service_role";

GRANT ALL ON TABLE "public"."admin_profiles" TO "anon";

GRANT ALL ON TABLE "public"."admin_profiles" TO "authenticated";

GRANT ALL ON TABLE "public"."admin_profiles" TO "service_role";

GRANT ALL ON TABLE "public"."inventory" TO "anon";

GRANT ALL ON TABLE "public"."inventory" TO "authenticated";

GRANT ALL ON TABLE "public"."inventory" TO "service_role";

GRANT ALL ON TABLE "public"."order_items" TO "anon";

GRANT ALL ON TABLE "public"."order_items" TO "authenticated";

GRANT ALL ON TABLE "public"."order_items" TO "service_role";

GRANT ALL ON TABLE "public"."orders" TO "anon";

GRANT ALL ON TABLE "public"."orders" TO "authenticated";

GRANT ALL ON TABLE "public"."orders" TO "service_role";

GRANT ALL ON TABLE "public"."payment_qr_codes" TO "anon";

GRANT ALL ON TABLE "public"."payment_qr_codes" TO "authenticated";

GRANT ALL ON TABLE "public"."payment_qr_codes" TO "service_role";

GRANT ALL ON TABLE "public"."payment_settings" TO "anon";

GRANT ALL ON TABLE "public"."payment_settings" TO "authenticated";

GRANT ALL ON TABLE "public"."payment_settings" TO "service_role";

GRANT ALL ON TABLE "public"."payments" TO "anon";

GRANT ALL ON TABLE "public"."payments" TO "authenticated";

GRANT ALL ON TABLE "public"."payments" TO "service_role";

GRANT ALL ON TABLE "public"."product_images" TO "anon";

GRANT ALL ON TABLE "public"."product_images" TO "authenticated";

GRANT ALL ON TABLE "public"."product_images" TO "service_role";

GRANT ALL ON TABLE "public"."products" TO "anon";

GRANT ALL ON TABLE "public"."products" TO "authenticated";

GRANT ALL ON TABLE "public"."products" TO "service_role";

GRANT ALL ON TABLE "public"."promo_codes" TO "anon";

GRANT ALL ON TABLE "public"."promo_codes" TO "authenticated";

GRANT ALL ON TABLE "public"."promo_codes" TO "service_role";

GRANT ALL ON TABLE "public"."qr_links" TO "anon";

GRANT ALL ON TABLE "public"."qr_links" TO "authenticated";

GRANT ALL ON TABLE "public"."qr_links" TO "service_role";

GRANT ALL ON TABLE "public"."reviews" TO "anon";

GRANT ALL ON TABLE "public"."reviews" TO "authenticated";

GRANT ALL ON TABLE "public"."reviews" TO "service_role";

GRANT ALL ON TABLE "public"."settings" TO "anon";

GRANT ALL ON TABLE "public"."settings" TO "authenticated";

GRANT ALL ON TABLE "public"."settings" TO "service_role";

GRANT ALL ON TABLE "public"."size_inventory" TO "anon";

GRANT ALL ON TABLE "public"."size_inventory" TO "authenticated";

GRANT ALL ON TABLE "public"."size_inventory" TO "service_role";

ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON SEQUENCES TO "postgres";

ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON SEQUENCES TO "anon";

ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON SEQUENCES TO "authenticated";

ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON SEQUENCES TO "service_role";

ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON FUNCTIONS TO "postgres";

ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON FUNCTIONS TO "anon";

ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON FUNCTIONS TO "authenticated";

ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON FUNCTIONS TO "service_role";

ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON TABLES TO "postgres";

ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON TABLES TO "anon";

ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON TABLES TO "authenticated";

ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON TABLES TO "service_role";
