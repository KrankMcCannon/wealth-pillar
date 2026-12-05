import { validateDatabaseUrl } from '../../src/server/db/connection-config';

import { projectFingerprint } from '../../src/server/db/deployment-target';

// An independent allowlist, not a project inferred from the credential.
const productionFingerprint = '48a9675e55989f92f6a896d9d2c243056e8dfcf7392279a4c8be9606f1ad85a6';
export type ReleaseTarget = 'production' | 'local';

export class ReleaseError extends Error {}

export function requireMigrationEndpoint(
  value: string | undefined,
  target: ReleaseTarget,
  approvedFingerprint = productionFingerprint
) {
  if (!value) {
    throw new ReleaseError(
      'Set DATABASE_MIGRATION_URL in the protected environment or in .env.migrate.local.'
    );
  }
  let url: URL;
  try {
    url = validateDatabaseUrl(value, 'DATABASE_MIGRATION_URL');
  } catch {
    throw new ReleaseError(
      'DATABASE_MIGRATION_URL must be a valid PostgreSQL URI without overrides.'
    );
  }
  if (
    url.hash ||
    [...url.searchParams.keys()].some((key) => key !== 'sslmode') ||
    url.searchParams.getAll('sslmode').length > 1 ||
    !['', 'require', 'verify-ca', 'verify-full'].includes(url.searchParams.get('sslmode') ?? '')
  ) {
    throw new ReleaseError(
      'Only the sslmode query parameter is allowed in DATABASE_MIGRATION_URL.'
    );
  }
  if (target === 'local') {
    if (
      !['localhost', '127.0.0.1', '[::1]'].includes(url.hostname) ||
      !/^\/wealth_pillar_[a-z0-9_]+$/.test(url.pathname) ||
      url.username !== 'postgres' ||
      url.search
    ) {
      throw new ReleaseError(
        'Local migrations require a loopback wealth_pillar_* database and role postgres.'
      );
    }
    return url.href;
  }
  if (!url.password || url.pathname !== '/postgres') {
    throw new ReleaseError('Use the URI for the postgres database with its database password.');
  }
  const direct = /^db\.([a-z0-9]{20})\.supabase\.co$/.exec(url.hostname);
  const pooled = /^postgres\.([a-z0-9]{20})$/.exec(url.username);
  const directRef = url.username === 'postgres' && ['', '5432'].includes(url.port) && direct?.[1];
  const pooledRef =
    /^[a-z0-9-]+\.pooler\.supabase\.com$/.test(url.hostname) && url.port === '5432' && pooled?.[1];
  const ref = directRef || pooledRef;
  if (!ref || projectFingerprint(ref) !== approvedFingerprint) {
    throw new ReleaseError(
      'Wrong production target. In Supabase Wealth Pillar, choose Connect → URI → Session pooler (5432). Transaction pooler (6543) and pool_user are not allowed.'
    );
  }
  if (!url.port) url.port = '5432';
  return url.href;
}
