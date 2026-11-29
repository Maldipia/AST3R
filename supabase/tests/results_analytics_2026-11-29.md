# Real-visitor analytics — test results (2026-11-29)
DB (staging, rolled back): norm_source 10/10 rules; human session (FB+utm=social → facebook, PH mobile);
events stored, client 'purchase' ignored; sitemap landing → is_bot, stays flagged; bad ids rejected;
25-event cap; >1KB event data dropped; server purchase once with real order total; anon/customer blocked;
admin summary = direct SQL count, bots excluded (bots_filtered=1); rollup upsert idempotent.
DB (production, rolled back): ingest OK (facebook, not bot); anon read/ingest/summary blocked; 0 rows left.
/api/track (next start + mock Supabase): facebookexternalhit / curl / empty UA → nothing reaches DB;
iPhone + x-vercel-ip-country=PH → device mobile, country PH, attribution kept, purchase+unknown events stripped;
garbage body → 200; GET → 405; rate limit: 9 of 12 25-event batches accepted (225 ≤ 240).
Tracker (jsdom, tests/analytics/tracker.test.js): 9/9 — untouched page sends 0 after 6 s; scroll sends 1 batch
with attribution; no repeated attribution; own domain = direct; webdriver / owner flag / /admin muted;
batches ≤ 25; markOwner() drops queue. Bug found and fixed: interaction before first event was missed.
NOT yet done (needs deployment): the brief's live-site tests 1–4.
