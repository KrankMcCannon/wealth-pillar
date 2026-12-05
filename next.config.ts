import createNextIntlPlugin from 'next-intl/plugin';
import type { NextConfig } from 'next';
import { expectedDeploymentFingerprint } from './src/server/db/deployment-target';

const withNextIntl = createNextIntlPlugin();

const nextConfig: NextConfig = {
  // Only a non-secret digest is embedded; DATABASE_URL stays server-side at runtime.
  ...((process.env.NETLIFY === 'true' || process.env.VERCEL === '1') && {
    env: { WP_RUNTIME_DB_TARGET_SHA256: expectedDeploymentFingerprint(process.env) },
  }),
  reactCompiler: true,
  cacheComponents: true,
  // Prefetch tab shells (loading.tsx), not full dynamic RSC, so clicks paint immediately.
  partialPrefetching: true,
  experimental: {
    staleTimes: {
      dynamic: 180,
      static: 180,
    },
    optimizePackageImports: [
      'lucide-react',
      'date-fns',
      '@radix-ui/react-dialog',
      '@radix-ui/react-dropdown-menu',
      '@radix-ui/react-select',
      '@radix-ui/react-tabs',
    ],
  },
  images: {
    // Configure allowed remote image sources
    remotePatterns: [
      // Avatar service
      { protocol: 'https', hostname: 'api.dicebear.com' },
      // Authentication service
      { protocol: 'https', hostname: 'images.clerk.dev' },
      // Database service
      { protocol: 'https', hostname: '**.supabase.co' },
    ],
    // Optimize images during build and at runtime
    formats: ['image/avif', 'image/webp'],
    // Cache optimized images for 1 year (immutable in production)
    minimumCacheTTL: 60 * 60 * 24 * 365,
    // Responsive image sizes for common breakpoints
    deviceSizes: [640, 750, 828, 1080, 1200, 1920, 2048, 3840],
    imageSizes: [16, 32, 48, 64, 96, 128, 256, 384],
  },
};

export default withNextIntl(nextConfig);
