import { createPostgresClient } from '../../src/server/db/postgres-client';
import {
  expectedDeploymentFingerprint,
  approvedProductionFingerprint,
  requireRuntimeTarget,
} from '../../src/server/db/deployment-target';

async function main() {
  const market = process.argv[2] === 'market';
  const fingerprint = market
    ? approvedProductionFingerprint(process.env.WP_PRODUCTION_SUPABASE_REF)
    : expectedDeploymentFingerprint(process.env);
  const url = requireRuntimeTarget(process.env.DATABASE_URL, fingerprint);
  const client = createPostgresClient(url, { max: 1 });
  try {
    await client.begin(async (tx) => {
      await tx`set transaction read only`;
      await tx`set local statement_timeout = '5s'`;
      await tx`select last_checked_at, refresh_lease_until, refresh_lease_id,
        catalog_last_attempt_at, catalog_retry_at, catalog_gap_count from public.market_data_cache limit 0`;
      if (!market) {
        await tx`select archived_at from public.accounts limit 0`;
        await tx`select account_id, user_id, group_id from public.account_managers limit 0`;
        await tx`select deleted_at, historical_name, deleted_clerk_hash from public.users limit 0`;
        const [permissions] = await tx`select
          (has_table_privilege(current_user, 'public.account_managers', 'INSERT') and
           has_table_privilege(current_user, 'public.account_managers', 'DELETE')) as managers_write,
          has_column_privilege(current_user, 'public.accounts', 'archived_at', 'UPDATE') as archive_write,
          has_column_privilege(current_user, 'public.users', 'deleted_at', 'UPDATE') as retirement_write`;
        if (
          !permissions?.managers_write ||
          !permissions.archive_write ||
          !permissions.retirement_write
        )
          throw new Error('Required runtime write privileges are missing');
        await tx`select member_transfer_recipient_id from public.transactions limit 0`;
        await tx`select user_id, group_id, account_id from public.member_transfer_settings limit 0`;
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

main().catch((error: unknown) => {
  process.stderr.write(
    (error instanceof Error ? error.message : 'Deployment verification failed') + '\n'
  );
  process.exitCode = 1;
});
