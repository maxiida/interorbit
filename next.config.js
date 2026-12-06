/** @type {import('next').NextConfig} */
const nextConfig = {
  output: 'standalone',
  env: {
    // Expose USE_DB to client-side code as NEXT_PUBLIC_USE_DB.
    NEXT_PUBLIC_USE_DB: process.env.USE_DB || 'false',
    // Only an explicit USE_DB=false counts as the demo; an unset value in production must not.
    NEXT_PUBLIC_DEMO_MODE: String((process.env.USE_DB || '').trim().toLowerCase() === 'false'),
  },
  experimental: {
    serverComponentsExternalPackages: ['@prisma/client'],
  },
  webpack: (config, { dev }) => {
    if (dev && config.cache && typeof config.cache === 'object') {
      config.cache.maxMemoryGenerations = 1;
    }
    return config;
  },
};

module.exports = nextConfig;
