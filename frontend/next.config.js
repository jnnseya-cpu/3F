/** @type {import('next').NextConfig} */

// Security headers — applied to every route
const securityHeaders = [
  // Force HTTPS for 2 years, include subdomains
  { key: 'Strict-Transport-Security', value: 'max-age=63072000; includeSubDomains; preload' },
  // Prevent clickjacking
  { key: 'X-Frame-Options', value: 'DENY' },
  // Prevent MIME sniffing
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  // Referrer privacy
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  // Restrict browser features
  { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=(), payment=()' },
  // XSS protection (legacy browsers)
  { key: 'X-XSS-Protection', value: '1; mode=block' },
  // Cross-origin isolation / anti-leak
  { key: 'Cross-Origin-Opener-Policy', value: 'same-origin' },
  { key: 'Cross-Origin-Resource-Policy', value: 'same-origin' },
  { key: 'X-Permitted-Cross-Domain-Policies', value: 'none' },
  { key: 'X-DNS-Prefetch-Control', value: 'off' },
  // Content Security Policy
  {
    key: 'Content-Security-Policy',
    value: [
      "default-src 'self'",
      // Analytics: Meta Pixel (connect.facebook.net) + Google tag (googletagmanager.com)
      "script-src 'self' 'unsafe-inline' 'unsafe-eval' https://connect.facebook.net https://www.googletagmanager.com https://challenges.cloudflare.com",
      "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
      "font-src 'self' https://fonts.gstatic.com",
      "img-src 'self' data: blob: https:",
      // Analytics beacons: Meta (facebook.com) + Google (analytics/GTM)
      "connect-src 'self' https://www.facebook.com https://www.google-analytics.com https://region1.google-analytics.com https://www.googletagmanager.com https://challenges.cloudflare.com",
      "object-src 'none'",
      // Turnstile renders its challenge in a Cloudflare-hosted iframe
      "frame-src https://challenges.cloudflare.com",
      "frame-ancestors 'none'",
      "base-uri 'self'",
      "form-action 'self'",
      "upgrade-insecure-requests",
    ].join('; '),
  },
];

const nextConfig = {
  reactStrictMode: true,
  poweredByHeader: false, // hide X-Powered-By
  // firebase-admin uses Node built-ins/native deps — keep it out of the
  // bundle so it runs correctly in the serverless function.
  experimental: { serverComponentsExternalPackages: ['firebase-admin'] },
  // No next/image usage in the app — disable the Image Optimization remote
  // fetcher entirely (removes the SSRF/DoS surface flagged for 14.x).
  images: { unoptimized: true },
  env: {
    NEXT_PUBLIC_APP_NAME: "Le Congo D'Abord",
  },
  async headers() {
    return [
      {
        source: '/:path*',
        headers: securityHeaders,
      },
    ];
  },
}

module.exports = nextConfig
