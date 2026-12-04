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

export function expectedDeploymentFingerprint(env: Readonly<Record<string, string | undefined>>) {
  const production = env.WP_PRODUCTION_SUPABASE_REF ?? '';
  const preview = env.WP_PREVIEW_SUPABASE_REF ?? '';
  if (!projectRef.test(production) || !projectRef.test(preview) || production === preview)
    throw new Error(
      'Configure distinct approved production and preview Supabase project references'
    );
  if (env.CONTEXT === 'production') return projectFingerprint(production);
  if (!['deploy-preview', 'branch-deploy'].includes(env.CONTEXT ?? ''))
    throw new Error('Unexpected Netlify deployment context');
  if (
    !env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY?.startsWith('pk_test_') ||
    !env.CLERK_SECRET_KEY?.startsWith('sk_test_')
  )
    throw new Error('Preview requires Clerk development keys, not production keys');
  return projectFingerprint(preview);
}
