import { createHash } from 'node:crypto';
import { validateDatabaseUrl } from './connection-config';

const projectRef = /^[a-z0-9]{20}$/;
export function supabaseRuntimeProject(value: string) {
  const url = validateDatabaseUrl(value);
  // Only accept provider-owned endpoints and an explicit least-privilege role.
  // Do not infer identity from credentials on arbitrary hosts or from URL query overrides.
  if (
    !['/postgres'].includes(url.pathname) ||
    [...url.searchParams.keys()].some((key) => key !== 'sslmode')
  ) {
    throw new Error('Deployment needs the Supabase postgres database without URL overrides');
  }
  const direct = /^db\.([a-z0-9]{20})\.supabase\.co$/.exec(url.hostname);
  if (direct && url.username === 'pool_user' && ['', '5432'].includes(url.port)) return direct[1]!;
  if (
    /^[a-z0-9-]+\.pooler\.supabase\.com$/.test(url.hostname) &&
    ['', '5432', '6543'].includes(url.port)
  ) {
    const pooled = /^pool_user\.([a-z0-9]{20})$/.exec(url.username);
    if (pooled) return pooled[1]!;
  }
  throw new Error('Deployment requires a Supabase runtime endpoint using pool_user');
}

export function projectFingerprint(ref: string) {
  return createHash('sha256').update(`wealth-pillar-supabase:${ref}`).digest('hex');
}

export function requireRuntimeTarget(url: string | undefined, fingerprint: string) {
  if (!url || projectFingerprint(supabaseRuntimeProject(url)) !== fingerprint)
    throw new Error('DATABASE_URL does not match the approved database for this deployment');
  return url;
}

export function approvedProductionFingerprint(ref: string | undefined) {
  if (!projectRef.test(ref ?? '')) {
    throw new Error('Configure WP_PRODUCTION_SUPABASE_REF for the approved production database');
  }
  return projectFingerprint(ref!);
}

export function expectedDeploymentFingerprint(env: Readonly<Record<string, string | undefined>>) {
  if (env.VERCEL === '1') {
    if (
      env.NETLIFY === 'true' ||
      env.VERCEL_ENV !== 'production' ||
      env.VERCEL_GIT_COMMIT_REF !== 'master' ||
      env.WP_VERCEL_PRODUCTION_ENABLED !== 'true'
    ) {
      throw new Error(
        'Vercel application database access requires opt-in Git production on master.'
      );
    }
    return approvedProductionFingerprint(env.WP_PRODUCTION_SUPABASE_REF);
  }
  if (env.CONTEXT !== 'production') {
    throw new Error(
      'Public Netlify previews are disabled; use the isolated GitHub Actions preview'
    );
  }
  return approvedProductionFingerprint(env.WP_PRODUCTION_SUPABASE_REF);
}
