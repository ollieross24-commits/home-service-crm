import type { NextConfig } from "next";

// Cache Components is intentionally off: this is an authenticated, data-heavy
// app where almost every view is per-user and must be fresh. See docs/ARCHITECTURE.md.
const nextConfig: NextConfig = {
  typedRoutes: false,
  serverExternalPackages: ["postgres"],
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
