import type { NextConfig } from "next";

// Cache Components is intentionally off: this is an authenticated, data-heavy
// app where almost every view is per-user and must be fresh. See docs/ARCHITECTURE.md.
// On Vercel the site's address is known at build time, so APP_URL and
// BETTER_AUTH_URL don't have to be entered by hand.
// Preview deployments use their own branch address so sign-in works there too.
const vercelHost =
  process.env.VERCEL_ENV === "production"
    ? process.env.VERCEL_PROJECT_PRODUCTION_URL
    : process.env.VERCEL_BRANCH_URL || process.env.VERCEL_URL;
const siteUrl = process.env.APP_URL || (vercelHost ? `https://${vercelHost}` : undefined);
const authUrl = process.env.BETTER_AUTH_URL || siteUrl;

const nextConfig: NextConfig = {
  env: {
    ...(siteUrl ? { APP_URL: siteUrl } : {}),
    ...(authUrl ? { BETTER_AUTH_URL: authUrl } : {}),
  },
  typedRoutes: false,
  devIndicators: false,
  serverExternalPackages: ["postgres"],
  async headers() {
    return [
      // The app itself must never be shown inside another site (clickjacking).
      { source: "/((?!f/|q/|g/|embed\\.js).*)", headers: [{ key: "Content-Security-Policy", value: "frame-ancestors 'self'" }, { key: "X-Frame-Options", value: "SAMEORIGIN" }] },
      // Public website forms are made to be embedded anywhere.
      { source: "/f/:path*", headers: [{ key: "Content-Security-Policy", value: "frame-ancestors *" }] },
      { source: "/q/:path*", headers: [{ key: "Content-Security-Policy", value: "frame-ancestors *" }] },
      { source: "/g/:path*", headers: [{ key: "Content-Security-Policy", value: "frame-ancestors *" }] },
    ];
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
