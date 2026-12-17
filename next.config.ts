import type { NextConfig } from "next";

// Extra hostnames allowed to reach the dev server (for example a tunnel used to
// test on a phone). Comma-separated, set in .env.local. Has no effect in production.
const allowedDevOrigins = (process.env.ALLOWED_DEV_ORIGINS ?? "")
  .split(",")
  .map(s => s.trim())
  .filter(Boolean);

const nextConfig: NextConfig = {
  allowedDevOrigins,
  // The agenda item title lookup reads every items and vote file by directory
  // listing, which file tracing can't follow on its own.
  outputFileTracingIncludes: {
    '/api/tmmis-items': ['./data/votes/**/*.json', './data/items/**/*.json'],
  },
  async headers() {
    return [{
      source: '/sw.js',
      headers: [
        { key: 'Cache-Control', value: 'no-cache, no-store, must-revalidate' },
        { key: 'Content-Type', value: 'application/javascript; charset=utf-8' },
        { key: 'Content-Security-Policy', value: "default-src 'self'; script-src 'self'" },
      ],
    }];
  },
};

export default nextConfig;
