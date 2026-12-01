import type { NextConfig } from "next";

// Cache Components is intentionally off: this is an authenticated, data-heavy
// app where almost every view is per-user and must be fresh. See docs/ARCHITECTURE.md.
const nextConfig: NextConfig = {
  typedRoutes: false,
  devIndicators: false,
  serverExternalPackages: ["postgres"],
  async headers() {
    return [
      // The app itself must never be shown inside another site (clickjacking).
      { source: "/((?!f/|q/|embed\\.js).*)", headers: [{ key: "Content-Security-Policy", value: "frame-ancestors 'self'" }, { key: "X-Frame-Options", value: "SAMEORIGIN" }] },
      // Public website forms are made to be embedded anywhere.
      { source: "/f/:path*", headers: [{ key: "Content-Security-Policy", value: "frame-ancestors *" }] },
      { source: "/q/:path*", headers: [{ key: "Content-Security-Policy", value: "frame-ancestors *" }] },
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
