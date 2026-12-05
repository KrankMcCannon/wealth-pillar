# Pilot Vercel · Wealth Pillar

> Historical record only. This pilot procedure does not apply to current releases.
> Follow the [Vercel production runbook](vercel-production.md) instead.

Netlify remains the serving deployment during the pilot. Do not change DNS,
webhook destinations, or scheduled jobs until the cutover decision.

## Vercel project

- Git repository: `KrankMcCannon/wealth-pillar`; production branch: `master`.
  Release via the connected GitHub integration, with the production commit
  associated with the GitHub account `KrankMcCannon`. Do not redeploy the
  network-only uploads; they do not contain the application or its build script.
- Next.js, Node 24, pnpm from packageManager, one Functions region: `fra1`.
- Expose the Vercel system environment variables to the build. Production builds
  need the provider's branch and SHA; unlinked uploads cannot release the app.
- Use standard Vercel Authentication for deployment URLs and keep Clerk
  protection on app routes. No public application preview: the build refuses any
  non-production environment, and PR previews continue with synthetic GitHub CI.
- Set `WP_PRODUCTION_SUPABASE_REF` and the existing least-privilege
  `DATABASE_URL` (pool_user, strict TLS) only in Production. Never copy a
  migration/admin URL to Vercel. Set `NEXT_PUBLIC_APP_URL` to the verified
  Vercel app origin and set the matching Clerk publishable and secret keys
  in their appropriate scope. No keys go into Git or a chat message.
- Only once all production settings are in place, set
  `WP_VERCEL_PRODUCTION_ENABLED=true` in Production. The shared build
  preflight verifies the approved target and expected schema with read-only
  SQL, never runs migrations, and only then writes the commit receipt.
- Keep existing webhooks/cron on Netlify during the pilot. Verify Clerk account
  continuity and the authenticated pages via the new origin before comparing or
  promoting. Neither a ready build nor a production region certifies all privacy
  or data-residency requirements.

## Compare

First, a network-only probe can compare the same Supabase pooler from Cleveland
and Frankfurt: TCP and PostgreSQL TLS negotiation, no password, no query and no
household data. This does not measure application performance.

Then compare **the same deployed application SHA** on Netlify and Vercel from the
same device and connection. Compare cold separately from warm navigation,
first content, and create receipt confirmation, using isolated synthetic data
or read-only browsing for the real household; do not make test transactions
against live data. Use the existing P0 log on each provider for SQL timing and
request identity. Keep both services until authentication, cache behavior,
webhook handoff, migration gating, and repeatable speed gains are verified.

## Web Analytics

The official Next.js Analytics adapter runs only on Vercel Production and only
inside the dashboard layout. It reports page views for fixed dashboard roots;
auth and callback routes, detail paths, custom events, query strings and
fragments are excluded. The before-send filter honors Do Not Track and Global
Privacy Control signals. Vercel responses only send the origin in HTTP referrers.
Never add financial data, scope IDs or search terms as event properties.

Analytics measures traffic, not the database or app latency. After publication,
visit a dashboard root on the Vercel app and verify a page view in the Vercel
Analytics dashboard; keep the P0 instrumentation for server timings.

Speed Insights uses the same Vercel Production dashboard gate and URL whitelist.
It collects browser Web Vitals only, with query strings and fragments stripped
and the reported route normalized to the exact allowed root. It does not
replace P0 for identifying slow server actions and Postgres round trips.
