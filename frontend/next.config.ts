import type { NextConfig } from "next";

const rawBackendProxyUrl = process.env.BACKEND_PROXY_URL?.trim().replace(/\/+$/, "");
const hasValidProxyTarget = Boolean(
  rawBackendProxyUrl && /^https?:\/\//i.test(rawBackendProxyUrl)
);

const nextConfig: NextConfig = {
  cacheComponents: true,
  partialPrefetching: true,
  env: {
    NEXT_PUBLIC_API_PROXY_ACTIVE: hasValidProxyTarget ? "true" : "",
  },
  experimental: {
    proxyTimeout: 120_000,
  },
  ...(hasValidProxyTarget && rawBackendProxyUrl
    ? {
        async rewrites() {
          return [
            {
              source: "/api/:path*",
              destination: `${rawBackendProxyUrl}/api/:path*`,
            },
          ];
        },
      }
    : {}),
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
