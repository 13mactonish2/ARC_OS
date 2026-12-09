import type { NextConfig } from "next";

const securityHeaders = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "X-DNS-Prefetch-Control", value: "off" },
  // camera / mic / display-capture only from the app itself — no third-party embedding of media devices
  { key: "Permissions-Policy", value: "camera=(self), microphone=(self), display-capture=(self), geolocation=(self)" },
];

const nextConfig: NextConfig = {
  output: "standalone",
  /* deploy-hotfix v5.3 — out-of-tree staged builds: scripts/build-staged.sh
     compiles into .next-staging (via NEXT_BUILD_DIST_DIR) and swaps it into
     .next only AFTER validation, so the live server never sees BUILD_ID or
     standalone vanish mid-run (the torn-state outage mode). Unset → ".next"
     exactly as before; serving/boot paths are unaffected. */
  distDir: process.env.NEXT_BUILD_DIST_DIR || ".next",
  /* confine trace collection to THIS project — without it Next walks up the
     directory tree hunting for a workspace root and trace collection
     ("Collecting build traces") balloons past the Node heap cap on 4GB boxes */
  outputFileTracingRoot: process.cwd(),
  /* keep bulky data dirs out of the trace walk — nft's file graph was
     OOM-ing the build heap on the 4GB sandbox box (Task: deploy-fix) */
  outputFileTracingExcludes: {
    "*": [
      "./gitdata/**",
      "./qa/**",
      "./upload/**",
      "./download/**",
      "./node_modules/typescript/**",
      "./node_modules/@types/**",
    ],
  },
  /* lower webpack peak memory during compile (Next 15+/16 experimental flag) */
  experimental: {
    webpackMemoryOptimizations: true,
  },
  /* config options here */
  typescript: {
    ignoreBuildErrors: true,
  },
  reactStrictMode: false,
  /* webpack dev fallback — office libs (pptxgenjs) reference node: builtins */
  webpack: (config, { webpack }) => {
    /* v5.9 deploy-fix NOTE: a webpack filesystem cache (persistent across
       builds) was PROVEN UNSAFE here — on this 4GB box it OOM-killed all
       3 compile attempts (2026-12-09 06:05-06:12) during the compile phase
       with ~3.4GB system-available: cache pack-serialization overhead on a
       60+ app tree exceeds the build memory ceiling. Cold compiles without
       it are the proven-safe path (~2.2-2.6 min); the 180s platform-deploy
       budget is instead solved by the build-staged v5.9 FAST-PATH, which
       reuses a fresh live build and skips compiling entirely. */
    config.plugins.push(
      new webpack.NormalModuleReplacementPlugin(/^node:/, (resource: { request: string }) => {
        resource.request = resource.request.replace(/^node:/, "");
      })
    );
    config.resolve.fallback = {
      ...config.resolve.fallback,
      fs: false,
      path: false,
      stream: false,
      zlib: false,
      https: false,
      http: false,
      /* wasmoon (Lua 5.4 WASM VM) probes the Node module loader to load its
         glue.wasm from disk — in the browser it resolves the asset instead */
      module: false,
    };
    return config;
  },
  async headers() {
    return [
      { source: "/(.*)", headers: securityHeaders },
      /* HTML documents must never be pinned by shared caches — every build
         ships a new page-chunk hash, so a stale shell = "nothing changed".
         Chunks under /_next/static keep their own immutable caching. */
      { source: "/", headers: [{ key: "Cache-Control", value: "no-store, must-revalidate" }] },
      { source: "/website", headers: [{ key: "Cache-Control", value: "no-store, must-revalidate" }] },
      { source: "/unlock", headers: [{ key: "Cache-Control", value: "no-store, must-revalidate" }] },
    ];
  },
  async rewrites() {
    return {
      beforeFiles: [
        /* pretty URL for the showcase site (public/website/index.html) —
           standalone mode serves exact file paths only, so map /website → the file */
        { source: "/website", destination: "/website/index.html" },
        /* Task 22 — remote-unlock page for the phone (public/unlock/index.html);
           same standalone exact-path trap, so map /unlock → the file */
        { source: "/unlock", destination: "/unlock/index.html" },
        /* deploy-refix 5 — ALL-GAMES-BLOCKED FIX: the 171 arcade-player titles
           load the Flash runtime with ABSOLUTE paths (loadScript('/flash-runtime/
           ruffle/ruffle.js'), fetch('/runtime/<id>/game.swf')) that resolve
           against OUR origin and used to 404. Map them onto the working pipes:
           /flash-runtime/* → the curl passthrough (Cloudflare only passes the
           curl handshake), /runtime/<slug>/* → the caching mirror route (first
           fetch caches the SWF under mirror/games/<slug>/ — then it survives
           origin outages AND gets vaulted forever). */
        { source: "/flash-runtime/:path*", destination: "/api/games/p2b/flash-runtime/:path*" },
        { source: "/runtime/:slug", destination: "/api/games/file/:slug" },
        { source: "/runtime/:slug/:path*", destination: "/api/games/file/:slug/:path*" },
      ],
      afterFiles: [],
      fallback: [],
    };
  },
};

export default nextConfig;
