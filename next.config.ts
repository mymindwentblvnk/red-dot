import type { NextConfig } from 'next';

const securityHeaders = [
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  { key: 'X-Frame-Options', value: 'DENY' },
  { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=()' },
  { key: 'Strict-Transport-Security', value: 'max-age=63072000; includeSubDomains' },
  // Firebase sign-in uses a popup that must be able to talk back to this window
  { key: 'Cross-Origin-Opener-Policy', value: 'same-origin-allow-popups' },
];

// Shown in the problem report, so it is clear which build a device is running (a home-screen app can be stale)
const build = `${(process.env.GITHUB_SHA ?? '').slice(0, 7)} ${new Date().toISOString().slice(0, 16).replace('T', ' ')} UTC`.trim();

const config: NextConfig = {
  env: { NEXT_PUBLIC_BUILD: build },
  poweredByHeader: false,
  devIndicators: false,
  // Google's client libraries break when bundled (protobufjs, e.g. writing the
  // number 0 fails with "toProto3JSON: don't know how to convert value 0"), so
  // Node loads them from node_modules as they are.
  serverExternalPackages: ['@google-cloud/firestore', 'google-gax', 'google-auth-library', 'protobufjs'],
  async rewrites() {
    const firebase = 'https://reddot-game-x7.firebaseapp.com/__';
    return [
      { source: '/__/auth/:path*', destination: `${firebase}/auth/:path*` },
      { source: '/__/firebase/init.json', destination: `${firebase}/firebase/init.json` },
    ];
  },
  async headers() {
    return [
      // not on /__/ : Firebase's sign-in pages must be allowed in a frame
      { source: '/((?!__/).*)', headers: securityHeaders },
      // the service worker file must always be checked for updates
      { source: '/sw.js', headers: [{ key: 'Cache-Control', value: 'no-cache, max-age=0' }, { key: 'Service-Worker-Allowed', value: '/' }] },
    ];
  },
};

export default config;
