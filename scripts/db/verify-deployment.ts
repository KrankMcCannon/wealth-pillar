import { createPostgresClient } from '../../src/server/db/postgres-client';
import {
  expectedDeploymentFingerprint,
  projectFingerprint,
  requireRuntimeTarget,
} from '../../src/server/db/deployment-target';

async function main() {
  const market = process.argv[2] === 'market';
  const marketRef = process.env.WP_PRODUCTION_SUPABASE_REF ?? '';
  if (market && !/^[a-z0-9]{20}$/.test(marketRef))
    throw new Error('Configure WP_PRODUCTION_SUPABASE_REF for the market job');
  const fingerprint = market
    ? projectFingerprint(marketRef)
    : expectedDeploymentFingerprint(process.env);
  const url = requireRuntimeTarget(process.env.DATABASE_URL, fingerprint);
  const client = createPostgresClient(url, { max: 1 });
  try {
    await client.begin(async (tx) => {
      await tx`set transaction read only`;
      await tx`set local statement_timeout = '5s'`;
      await tx`select last_checked_at, refresh_lease_until, refresh_lease_id from public.market_data_cache limit 0`;
      if (!market) {
        await tx`select user_id from public.budget_categories limit 0`;
        await tx`select period_id, budget_id, category_key, position from public.budget_period_categories limit 0`;
      }
    });
  } catch {
    // Provider errors can contain network metadata. Do not log DSNs or query output.
    throw new Error(
      'Required runtime schema is unavailable with this role; verify migrations and connectivity'
    );
  } finally {
    await client.end({ timeout: 5 });
  }
  process.stdout.write('Approved database target and runtime schema verified (read-only).\n');
}

void main().catch((error: unknown) => {
  process.stderr.write(
    (error instanceof Error ? error.message : 'Deployment verification failed') + '\n'
  );
  process.exitCode = 1;
});
