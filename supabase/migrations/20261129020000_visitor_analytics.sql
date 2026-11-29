-- =====================================================================
-- AST3R — REAL-VISITOR ANALYTICS (additive; no existing data touched)
-- Tables are private (RLS on, no policies, no grants to anon/authenticated).
-- Writes only via track_ingest() / track_purchase() with the service role.
-- Admins read via analytics_summary() (checks is_admin()).
-- Bot sessions are kept (flagged, reversible) but excluded from every number.
-- Day boundaries use Asia/Manila time.
-- =====================================================================

CREATE TABLE IF NOT EXISTS public.visitors (
  visitor_id      text PRIMARY KEY CHECK (visitor_id ~ '^[A-Za-z0-9_-]{8,64}$'),
  first_seen_at   timestamptz NOT NULL DEFAULT now(),
  last_seen_at    timestamptz NOT NULL DEFAULT now(),
  total_sessions  integer NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS public.visitor_sessions (
  session_id    text PRIMARY KEY CHECK (session_id ~ '^[A-Za-z0-9_-]{8,64}$'),
  visitor_id    text NOT NULL REFERENCES public.visitors(visitor_id) ON DELETE CASCADE,
  started_at    timestamptz NOT NULL DEFAULT now(),
  last_seen_at  timestamptz NOT NULL DEFAULT now(),
  landing_page  text,
  referrer      text,
  utm_source    text,
  utm_medium    text,
  utm_campaign  text,
  source        text NOT NULL DEFAULT 'direct',
  device_type   text CHECK (device_type IN ('mobile','tablet','desktop')),
  country       text,
  is_bot        boolean NOT NULL DEFAULT false,
  bot_reason    text
);
CREATE INDEX IF NOT EXISTS idx_visitor_sessions_bot_started ON public.visitor_sessions (is_bot, started_at);
CREATE INDEX IF NOT EXISTS idx_visitor_sessions_visitor ON public.visitor_sessions (visitor_id);
CREATE INDEX IF NOT EXISTS idx_visitor_sessions_last_seen ON public.visitor_sessions (last_seen_at);

CREATE TABLE IF NOT EXISTS public.page_views (
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  session_id  text NOT NULL REFERENCES public.visitor_sessions(session_id) ON DELETE CASCADE,
  visitor_id  text NOT NULL,
  page_path   text NOT NULL,
  item_code   text,
  viewed_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_page_views_session ON public.page_views (session_id);
CREATE INDEX IF NOT EXISTS idx_page_views_viewed ON public.page_views (viewed_at);

CREATE TABLE IF NOT EXISTS public.visitor_events (
  id            bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  session_id    text REFERENCES public.visitor_sessions(session_id) ON DELETE CASCADE,
  visitor_id    text,
  event_type    text NOT NULL CHECK (event_type IN ('product_view','search','category_view','size_filter',
                  'brand_filter','add_to_cart','remove_from_cart','begin_checkout','checkout_error',
                  'track_order_view','order_form_submit','purchase')),
  item_code     text,
  sku           text,
  order_number  text,
  event_data    jsonb CHECK (event_data IS NULL OR pg_column_size(event_data) <= 1024),
  created_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_visitor_events_type_created ON public.visitor_events (event_type, created_at);
CREATE INDEX IF NOT EXISTS idx_visitor_events_session ON public.visitor_events (session_id);
CREATE UNIQUE INDEX IF NOT EXISTS uq_visitor_events_purchase ON public.visitor_events (order_number) WHERE event_type = 'purchase';

CREATE TABLE IF NOT EXISTS public.visitor_daily_stats (
  report_date      date PRIMARY KEY,
  unique_visitors  integer NOT NULL DEFAULT 0,
  total_sessions   integer NOT NULL DEFAULT 0,
  page_views       integer NOT NULL DEFAULT 0,
  product_views    integer NOT NULL DEFAULT 0,
  searches         integer NOT NULL DEFAULT 0,
  add_to_carts     integer NOT NULL DEFAULT 0,
  checkout_starts  integer NOT NULL DEFAULT 0,
  completed_orders integer NOT NULL DEFAULT 0,
  revenue          numeric(12,2) NOT NULL DEFAULT 0,
  by_source        jsonb NOT NULL DEFAULT '{}'::jsonb,
  by_device        jsonb NOT NULL DEFAULT '{}'::jsonb,
  updated_at       timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.visitors            ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.visitor_sessions    ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.page_views          ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.visitor_events      ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.visitor_daily_stats ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.visitors, public.visitor_sessions, public.page_views,
              public.visitor_events, public.visitor_daily_stats FROM anon, authenticated;

COMMENT ON TABLE public.visitors            IS 'Analytics: one row per browser (random id in localStorage). No personal data.';
COMMENT ON TABLE public.visitor_sessions    IS 'Analytics: one row per browsing session. is_bot rows are excluded from all reports but kept (reversible).';
COMMENT ON TABLE public.page_views          IS 'Analytics: pages viewed by human-gated sessions.';
COMMENT ON TABLE public.visitor_events      IS 'Analytics: shopping events. purchase rows are written server-side when an order is placed.';
COMMENT ON TABLE public.visitor_daily_stats IS 'Analytics: daily rollup (Asia/Manila days), bots excluded. Filled by analytics_rollup().';

-- ---------------------------------------------------------------------
-- norm_source(referrer, utm_source, client_source)
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.norm_source(p_ref text, p_utm text, p_src text DEFAULT NULL)
RETURNS text LANGUAGE plpgsql IMMUTABLE SET search_path = public AS $$
DECLARE
  r text := lower(coalesce(trim(p_ref), ''));
  u text := lower(coalesce(nullif(trim(p_utm), ''), nullif(trim(p_src), ''), ''));
  host text;
BEGIN
  host := substring(r from '^(?:[a-z]+://)?([^/:?#]+)');
  IF host IS NOT NULL AND (host = 'ast3r.store' OR host LIKE '%.ast3r.store') THEN r := ''; host := NULL; END IF;
  IF r = '' THEN host := NULL; END IF;

  -- referrer wins
  IF host IS NOT NULL THEN
    IF host ~ '(^|\.)(facebook\.com|fb\.com|fb\.me|messenger\.com)$' OR host ~ '(^|\.)facebook\.' THEN RETURN 'facebook'; END IF;
    IF host ~ '(^|\.)instagram\.' OR host = 'ig.me' THEN RETURN 'instagram'; END IF;
    IF host ~ '(^|\.)tiktok\.' THEN RETURN 'tiktok'; END IF;
    IF host ~ '(^|\.)google\.' THEN RETURN 'google'; END IF;
  END IF;

  IF u <> '' THEN
    IF u IN ('fb','facebook','meta','messenger') THEN RETURN 'facebook'; END IF;
    IF u IN ('ig','instagram') THEN RETURN 'instagram'; END IF;
    IF u IN ('tt','tiktok') THEN RETURN 'tiktok'; END IF;
    IF u IN ('google') THEN RETURN 'google'; END IF;
    IF u NOT IN ('direct','referral') THEN RETURN left(regexp_replace(u, '[^a-z0-9_.-]', '', 'g'), 40); END IF;
  END IF;

  IF host IS NOT NULL THEN RETURN 'referral'; END IF;
  RETURN 'direct';
END $$;

-- ---------------------------------------------------------------------
-- track_ingest(payload)  — service role only
-- payload: { v, s, bot?, device?, country?,
--            attr?: {landing, ref, utm_source, utm_medium, utm_campaign, src},
--            events: [{t, p?, ic?, sku?, on?, d?, ts?}] }   (max 25 events)
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.track_ingest(payload jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_vid     text := left(payload->>'v', 64);
  v_sid     text := left(payload->>'s', 64);
  v_attr    jsonb := coalesce(payload->'attr', '{}'::jsonb);
  v_events  jsonb := coalesce(payload->'events', '[]'::jsonb);
  v_device  text := CASE WHEN payload->>'device' IN ('mobile','tablet','desktop') THEN payload->>'device' END;
  v_country text := upper(left(nullif(payload->>'country',''), 2));
  v_landing text;
  v_bot     boolean := coalesce((payload->>'bot')::boolean, false);
  v_reason  text;
  v_new     boolean := false;
  e         jsonb;
  v_t       text;
  v_ts      timestamptz;
  v_n       int := 0;
  v_data    jsonb;
BEGIN
  IF v_vid IS NULL OR v_vid !~ '^[A-Za-z0-9_-]{8,64}$' OR v_sid IS NULL OR v_sid !~ '^[A-Za-z0-9_-]{8,64}$' THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'bad_ids');
  END IF;
  IF jsonb_typeof(v_events) <> 'array' THEN v_events := '[]'::jsonb; END IF;

  -- landing page: explicit attribution, else the first page_view in this batch
  v_landing := left(coalesce(nullif(v_attr->>'landing',''),
      (SELECT x->>'p' FROM jsonb_array_elements(v_events) x WHERE x->>'t' = 'page_view' LIMIT 1)), 300);

  IF v_bot THEN v_reason := coalesce(left(payload->>'bot_reason', 80), 'client flagged'); END IF;
  IF v_landing ~* '\.(xml|txt|json|php)$' OR v_landing ~* '^/wp-' THEN v_bot := true; v_reason := 'landing path ' || v_landing; END IF;

  INSERT INTO visitors (visitor_id) VALUES (v_vid)
  ON CONFLICT (visitor_id) DO UPDATE SET last_seen_at = now();

  INSERT INTO visitor_sessions (session_id, visitor_id, landing_page, referrer, utm_source, utm_medium, utm_campaign,
                                source, device_type, country, is_bot, bot_reason)
  VALUES (v_sid, v_vid, v_landing, left(nullif(v_attr->>'ref',''), 300),
          left(nullif(v_attr->>'utm_source',''), 80), left(nullif(v_attr->>'utm_medium',''), 80),
          left(nullif(v_attr->>'utm_campaign',''), 120),
          norm_source(v_attr->>'ref', v_attr->>'utm_source', v_attr->>'src'),
          v_device, v_country, v_bot, v_reason)
  ON CONFLICT (session_id) DO UPDATE SET
    last_seen_at = now(),
    is_bot       = visitor_sessions.is_bot OR EXCLUDED.is_bot,           -- once flagged, stays flagged
    bot_reason   = coalesce(visitor_sessions.bot_reason, EXCLUDED.bot_reason),
    device_type  = coalesce(visitor_sessions.device_type, EXCLUDED.device_type),
    country      = coalesce(visitor_sessions.country, EXCLUDED.country)
  RETURNING (xmax = 0) INTO v_new;

  IF v_new THEN UPDATE visitors SET total_sessions = total_sessions + 1 WHERE visitor_id = v_vid; END IF;

  FOR e IN SELECT * FROM jsonb_array_elements(v_events) LIMIT 25 LOOP
    v_t  := e->>'t';
    v_ts := least(now(), greatest(now() - interval '1 hour', coalesce((e->>'ts')::timestamptz, now())));
    v_data := CASE WHEN jsonb_typeof(e->'d') = 'object' AND pg_column_size(e->'d') <= 1024 THEN e->'d' END;

    IF v_t = 'page_view' AND coalesce(e->>'p','') <> '' THEN
      INSERT INTO page_views (session_id, visitor_id, page_path, item_code, viewed_at)
      VALUES (v_sid, v_vid, left(e->>'p', 300), left(nullif(e->>'ic',''), 40), v_ts);
      IF coalesce(e->>'ic','') <> '' THEN
        INSERT INTO visitor_events (session_id, visitor_id, event_type, item_code, sku, created_at)
        VALUES (v_sid, v_vid, 'product_view', left(e->>'ic', 40), left(e->>'ic', 40), v_ts);
      END IF;
      v_n := v_n + 1;
    ELSIF v_t IN ('search','category_view','size_filter','brand_filter','add_to_cart','remove_from_cart',
                  'begin_checkout','checkout_error','track_order_view','order_form_submit') THEN
      INSERT INTO visitor_events (session_id, visitor_id, event_type, item_code, sku, order_number, event_data, created_at)
      VALUES (v_sid, v_vid, v_t, left(nullif(e->>'ic',''), 40), left(nullif(e->>'sku',''), 40),
              left(nullif(e->>'on',''), 40), v_data, v_ts);
      v_n := v_n + 1;
    END IF;   -- anything else (including 'purchase') is ignored here
  END LOOP;

  RETURN jsonb_build_object('ok', true, 'stored', v_n);
END $$;
REVOKE ALL ON FUNCTION public.track_ingest(jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.track_ingest(jsonb) TO service_role;

-- ---------------------------------------------------------------------
-- track_purchase(order_code, visitor_id, session_id)  — server-side only.
-- Always recorded (even without a session); amount comes from the order row.
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.track_purchase(p_order_code text, p_visitor_id text DEFAULT NULL, p_session_id text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_total numeric; v_sid text; v_vid text;
BEGIN
  SELECT total_amount INTO v_total FROM orders WHERE order_code = upper(p_order_code);
  IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'reason', 'order_not_found'); END IF;
  SELECT session_id, visitor_id INTO v_sid, v_vid FROM visitor_sessions WHERE session_id = p_session_id;
  INSERT INTO visitor_events (session_id, visitor_id, event_type, order_number, event_data)
  VALUES (v_sid, coalesce(v_vid, CASE WHEN p_visitor_id ~ '^[A-Za-z0-9_-]{8,64}$' THEN p_visitor_id END),
          'purchase', upper(p_order_code), jsonb_build_object('total', v_total))
  ON CONFLICT (order_number) WHERE event_type = 'purchase' DO NOTHING;
  RETURN jsonb_build_object('ok', true);
END $$;
REVOKE ALL ON FUNCTION public.track_purchase(text, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.track_purchase(text, text, text) TO service_role;

-- ---------------------------------------------------------------------
-- analytics_summary(from, to, prev_from, prev_to) — admins only
-- Bot sessions and their page views/events excluded everywhere.
-- Orders and revenue come from the orders table (real, server-side).
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.analytics_summary(p_from timestamptz, p_to timestamptz,
                                                    p_prev_from timestamptz DEFAULT NULL, p_prev_to timestamptz DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_cards jsonb; v_prev jsonb;
BEGIN
  IF coalesce(auth.role(), '') <> 'service_role' AND NOT coalesce(public.is_admin(), false) THEN
    RAISE EXCEPTION 'not authorized';
  END IF;

  WITH s AS (SELECT * FROM visitor_sessions WHERE NOT is_bot AND started_at >= p_from AND started_at < p_to)
  SELECT jsonb_build_object(
    'unique_visitors', (SELECT count(DISTINCT visitor_id) FROM s),
    'sessions',        (SELECT count(*) FROM s),
    'page_views',      (SELECT count(*) FROM page_views pv JOIN visitor_sessions vs USING (session_id)
                         WHERE NOT vs.is_bot AND pv.viewed_at >= p_from AND pv.viewed_at < p_to),
    'product_views',   (SELECT count(*) FROM visitor_events ve JOIN visitor_sessions vs USING (session_id)
                         WHERE NOT vs.is_bot AND ve.event_type = 'product_view' AND ve.created_at >= p_from AND ve.created_at < p_to),
    'searches',        (SELECT count(*) FROM visitor_events ve JOIN visitor_sessions vs USING (session_id)
                         WHERE NOT vs.is_bot AND ve.event_type = 'search' AND ve.created_at >= p_from AND ve.created_at < p_to),
    'add_to_carts',    (SELECT count(*) FROM visitor_events ve JOIN visitor_sessions vs USING (session_id)
                         WHERE NOT vs.is_bot AND ve.event_type = 'add_to_cart' AND ve.created_at >= p_from AND ve.created_at < p_to),
    'checkout_starts', (SELECT count(*) FROM visitor_events ve JOIN visitor_sessions vs USING (session_id)
                         WHERE NOT vs.is_bot AND ve.event_type = 'begin_checkout' AND ve.created_at >= p_from AND ve.created_at < p_to),
    'orders',          (SELECT count(*) FROM orders WHERE created_at >= p_from AND created_at < p_to AND status <> 'cancelled'),
    'revenue',         (SELECT coalesce(sum(total_amount),0) FROM orders WHERE created_at >= p_from AND created_at < p_to AND status <> 'cancelled'),
    'bots_filtered',   (SELECT count(*) FROM visitor_sessions WHERE is_bot AND started_at >= p_from AND started_at < p_to)
  ) INTO v_cards;

  IF p_prev_from IS NOT NULL AND p_prev_to IS NOT NULL THEN
    SELECT jsonb_build_object(
      'unique_visitors', (SELECT count(DISTINCT visitor_id) FROM visitor_sessions WHERE NOT is_bot AND started_at >= p_prev_from AND started_at < p_prev_to),
      'sessions',        (SELECT count(*) FROM visitor_sessions WHERE NOT is_bot AND started_at >= p_prev_from AND started_at < p_prev_to),
      'product_views',   (SELECT count(*) FROM visitor_events ve JOIN visitor_sessions vs USING (session_id)
                           WHERE NOT vs.is_bot AND ve.event_type = 'product_view' AND ve.created_at >= p_prev_from AND ve.created_at < p_prev_to),
      'orders',          (SELECT count(*) FROM orders WHERE created_at >= p_prev_from AND created_at < p_prev_to AND status <> 'cancelled'),
      'revenue',         (SELECT coalesce(sum(total_amount),0) FROM orders WHERE created_at >= p_prev_from AND created_at < p_prev_to AND status <> 'cancelled')
    ) INTO v_prev;
  END IF;

  RETURN jsonb_build_object(
    'cards', v_cards,
    'prev',  v_prev,
    'live_now', (SELECT count(*) FROM visitor_sessions WHERE NOT is_bot AND last_seen_at > now() - interval '5 minutes'),
    'chart', coalesce((
      SELECT jsonb_agg(jsonb_build_object('day', d, 'visitors', v, 'orders', o) ORDER BY d) FROM (
        SELECT g.d::date AS d,
          (SELECT count(DISTINCT visitor_id) FROM visitor_sessions WHERE NOT is_bot
             AND (started_at AT TIME ZONE 'Asia/Manila')::date = g.d::date) AS v,
          (SELECT count(*) FROM orders WHERE status <> 'cancelled'
             AND (created_at AT TIME ZONE 'Asia/Manila')::date = g.d::date) AS o
        FROM generate_series((p_from AT TIME ZONE 'Asia/Manila')::date,
                             ((p_to - interval '1 second') AT TIME ZONE 'Asia/Manila')::date, interval '1 day') g(d)) x), '[]'::jsonb),
    'sources', coalesce((SELECT jsonb_object_agg(source, n) FROM (
        SELECT source, count(*) n FROM visitor_sessions WHERE NOT is_bot AND started_at >= p_from AND started_at < p_to GROUP BY source) x), '{}'::jsonb),
    'devices', coalesce((SELECT jsonb_object_agg(coalesce(device_type,'unknown'), n) FROM (
        SELECT device_type, count(*) n FROM visitor_sessions WHERE NOT is_bot AND started_at >= p_from AND started_at < p_to GROUP BY device_type) x), '{}'::jsonb),
    'top_pages', coalesce((SELECT jsonb_agg(jsonb_build_object('path', page_path, 'views', n) ORDER BY n DESC) FROM (
        SELECT pv.page_path, count(*) n FROM page_views pv JOIN visitor_sessions vs USING (session_id)
        WHERE NOT vs.is_bot AND pv.viewed_at >= p_from AND pv.viewed_at < p_to
        GROUP BY pv.page_path ORDER BY count(*) DESC LIMIT 10) x), '[]'::jsonb),
    'top_products', coalesce((SELECT jsonb_agg(jsonb_build_object('sku', item_code, 'name', name, 'views', views, 'added', added) ORDER BY views DESC) FROM (
        SELECT ve.item_code, p.name,
               count(*) FILTER (WHERE ve.event_type = 'product_view') views,
               count(*) FILTER (WHERE ve.event_type = 'add_to_cart') added
        FROM visitor_events ve JOIN visitor_sessions vs USING (session_id) LEFT JOIN products p ON p.sku = ve.item_code
        WHERE NOT vs.is_bot AND ve.item_code IS NOT NULL AND ve.event_type IN ('product_view','add_to_cart')
          AND ve.created_at >= p_from AND ve.created_at < p_to
        GROUP BY ve.item_code, p.name HAVING count(*) FILTER (WHERE ve.event_type = 'product_view') > 0
        ORDER BY 3 DESC LIMIT 10) x), '[]'::jsonb),
    'funnel', jsonb_build_object(
        'sessions',        v_cards->'sessions',
        'viewed_product',  (SELECT count(DISTINCT ve.session_id) FROM visitor_events ve JOIN visitor_sessions vs USING (session_id)
                             WHERE NOT vs.is_bot AND ve.event_type = 'product_view' AND ve.created_at >= p_from AND ve.created_at < p_to),
        'added_to_cart',   (SELECT count(DISTINCT ve.session_id) FROM visitor_events ve JOIN visitor_sessions vs USING (session_id)
                             WHERE NOT vs.is_bot AND ve.event_type = 'add_to_cart' AND ve.created_at >= p_from AND ve.created_at < p_to),
        'began_checkout',  (SELECT count(DISTINCT ve.session_id) FROM visitor_events ve JOIN visitor_sessions vs USING (session_id)
                             WHERE NOT vs.is_bot AND ve.event_type = 'begin_checkout' AND ve.created_at >= p_from AND ve.created_at < p_to),
        'purchased',       (SELECT count(*) FROM visitor_events WHERE event_type = 'purchase' AND created_at >= p_from AND created_at < p_to))
  );
END $$;
REVOKE ALL ON FUNCTION public.analytics_summary(timestamptz, timestamptz, timestamptz, timestamptz) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.analytics_summary(timestamptz, timestamptz, timestamptz, timestamptz) TO authenticated, service_role;

-- ---------------------------------------------------------------------
-- analytics_rollup(days_back) — upserts visitor_daily_stats (never deletes)
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.analytics_rollup(p_days integer DEFAULT 3)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE d date; n int := 0; v_from timestamptz; v_to timestamptz;
BEGIN
  FOR d IN SELECT generate_series((now() AT TIME ZONE 'Asia/Manila')::date - (greatest(p_days,1) - 1),
                                  (now() AT TIME ZONE 'Asia/Manila')::date, interval '1 day')::date LOOP
    v_from := (d::timestamp AT TIME ZONE 'Asia/Manila');
    v_to   := ((d + 1)::timestamp AT TIME ZONE 'Asia/Manila');
    INSERT INTO visitor_daily_stats AS t (report_date, unique_visitors, total_sessions, page_views, product_views,
        searches, add_to_carts, checkout_starts, completed_orders, revenue, by_source, by_device, updated_at)
    SELECT d,
      (SELECT count(DISTINCT visitor_id) FROM visitor_sessions WHERE NOT is_bot AND started_at >= v_from AND started_at < v_to),
      (SELECT count(*) FROM visitor_sessions WHERE NOT is_bot AND started_at >= v_from AND started_at < v_to),
      (SELECT count(*) FROM page_views pv JOIN visitor_sessions vs USING (session_id) WHERE NOT vs.is_bot AND pv.viewed_at >= v_from AND pv.viewed_at < v_to),
      (SELECT count(*) FROM visitor_events ve JOIN visitor_sessions vs USING (session_id) WHERE NOT vs.is_bot AND ve.event_type='product_view' AND ve.created_at >= v_from AND ve.created_at < v_to),
      (SELECT count(*) FROM visitor_events ve JOIN visitor_sessions vs USING (session_id) WHERE NOT vs.is_bot AND ve.event_type='search' AND ve.created_at >= v_from AND ve.created_at < v_to),
      (SELECT count(*) FROM visitor_events ve JOIN visitor_sessions vs USING (session_id) WHERE NOT vs.is_bot AND ve.event_type='add_to_cart' AND ve.created_at >= v_from AND ve.created_at < v_to),
      (SELECT count(*) FROM visitor_events ve JOIN visitor_sessions vs USING (session_id) WHERE NOT vs.is_bot AND ve.event_type='begin_checkout' AND ve.created_at >= v_from AND ve.created_at < v_to),
      (SELECT count(*) FROM orders WHERE status <> 'cancelled' AND created_at >= v_from AND created_at < v_to),
      (SELECT coalesce(sum(total_amount),0) FROM orders WHERE status <> 'cancelled' AND created_at >= v_from AND created_at < v_to),
      coalesce((SELECT jsonb_object_agg(source, c) FROM (SELECT source, count(*) c FROM visitor_sessions
                 WHERE NOT is_bot AND started_at >= v_from AND started_at < v_to GROUP BY source) x), '{}'::jsonb),
      coalesce((SELECT jsonb_object_agg(coalesce(device_type,'unknown'), c) FROM (SELECT device_type, count(*) c FROM visitor_sessions
                 WHERE NOT is_bot AND started_at >= v_from AND started_at < v_to GROUP BY device_type) x), '{}'::jsonb),
      now()
    ON CONFLICT (report_date) DO UPDATE SET
      unique_visitors = EXCLUDED.unique_visitors, total_sessions = EXCLUDED.total_sessions,
      page_views = EXCLUDED.page_views, product_views = EXCLUDED.product_views, searches = EXCLUDED.searches,
      add_to_carts = EXCLUDED.add_to_carts, checkout_starts = EXCLUDED.checkout_starts,
      completed_orders = EXCLUDED.completed_orders, revenue = EXCLUDED.revenue,
      by_source = EXCLUDED.by_source, by_device = EXCLUDED.by_device, updated_at = now();
    n := n + 1;
  END LOOP;
  RETURN n;
END $$;
REVOKE ALL ON FUNCTION public.analytics_rollup(integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.analytics_rollup(integer) TO service_role;

-- ---------------------------------------------------------------------
-- Daily rollup schedule: 00:15 Asia/Manila (16:15 UTC), re-computes the last 3 days.
-- ---------------------------------------------------------------------
CREATE EXTENSION IF NOT EXISTS pg_cron;
SELECT cron.schedule('ast3r-analytics-rollup', '15 16 * * *', $$SELECT public.analytics_rollup(3)$$);
