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
    // Whether somebody set it by hand, or it's Vercel's guess. See src/server/own-address.ts.
    APP_URL_SET: process.env.APP_URL ? "1" : "",
    ...(authUrl ? { BETTER_AUTH_URL: authUrl } : {}),
  },
  typedRoutes: false,
  devIndicators: false,
  serverExternalPackages: ["postgres"],
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          // Never guess a file's type, never pass on a private link's address, always use https.
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" },
          // The app uses location (time clock, maps), photos and the microphone (calls in the dialer); nothing embedded in it gets those.
          { key: "Permissions-Policy", value: "camera=(self), geolocation=(self), microphone=(self), payment=(self), usb=()" },
        ],
      },
      // The app itself must never be shown inside another site (clickjacking).
      { source: "/((?!f/|q/|g/|b/|l/|p/report/|chat/|praise/|embed\\.js|chat\\.js).*)", headers: [{ key: "Content-Security-Policy", value: "frame-ancestors 'self'; base-uri 'self'; object-src 'self'" }, { key: "X-Frame-Options", value: "SAMEORIGIN" }] },
      // Public website forms are made to be embedded anywhere.
      { source: "/f/:path*", headers: [{ key: "Content-Security-Policy", value: "frame-ancestors *" }] },
      { source: "/q/:path*", headers: [{ key: "Content-Security-Policy", value: "frame-ancestors *" }] },
      { source: "/g/:path*", headers: [{ key: "Content-Security-Policy", value: "frame-ancestors *" }] },
      { source: "/l/:path*", headers: [{ key: "Content-Security-Policy", value: "frame-ancestors *" }] },
      { source: "/chat/:path*", headers: [{ key: "Content-Security-Policy", value: "frame-ancestors *" }] },
      // Reviews on the business's own website. Nothing there can be pressed.
      { source: "/praise/:path*", headers: [{ key: "Content-Security-Policy", value: "frame-ancestors *; base-uri 'self'; object-src 'self'" }] },
      { source: "/b/:path*", headers: [{ key: "Content-Security-Policy", value: "frame-ancestors *" }] },
      // A landing page's form can lead here from inside another site. There's nothing to press on it but links.
      { source: "/p/report/:path*", headers: [{ key: "Content-Security-Policy", value: "frame-ancestors *; base-uri 'self'; object-src 'self'" }] },
      // A booked meeting is private, unlike the page to book one.
      { source: "/b/m/:path*", headers: [{ key: "Content-Security-Policy", value: "frame-ancestors 'self'" }, { key: "X-Frame-Options", value: "SAMEORIGIN" }] },
      // A bought certificate is private, unlike the page that sells them.
      { source: "/g/c/:path*", headers: [{ key: "Content-Security-Policy", value: "frame-ancestors 'self'" }, { key: "X-Frame-Options", value: "SAMEORIGIN" }] },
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
