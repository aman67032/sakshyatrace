import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  outputFileTracingRoot: __dirname,
  async headers() {
    return [
      {
        source: "/verify",
        headers: [
          {
            key: "Content-Security-Policy",
            value:
              "default-src 'self'; script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval'; worker-src 'self' blob:; style-src 'self' 'unsafe-inline'; img-src 'self' blob: data:; media-src 'self' blob:; connect-src 'self' blob:; font-src 'self'; object-src 'none'; base-uri 'self'; form-action 'none'; frame-ancestors 'none'",
          },
          {
            key: "Referrer-Policy",
            value: "no-referrer",
          },
        ],
      },
    ];
  },
  async rewrites() {
    const pyUrl =
      process.env.PYTHON_API_URL?.trim().replace(/\/$/, "") ||
      (process.env.USE_LOCAL_PYTHON_API === "true" ? "http://127.0.0.1:8000" : "");
    if (pyUrl) {
      return [
        {
          source: "/api/:path((?!auth/).*)",
          destination: `${pyUrl}/api/:path`,
        },
      ];
    }
    return [];
  },
};

export default nextConfig;
