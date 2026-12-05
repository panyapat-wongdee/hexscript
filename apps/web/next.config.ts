import type { NextConfig } from "next";

function extractOrigin(rawUrl: string | undefined): string | null {
  if (!rawUrl) return null;
  try {
    return new URL(rawUrl).origin;
  } catch {
    return null;
  }
}

function buildContentSecurityPolicy(): string {
  const isDev = process.env.NODE_ENV !== "production";
  const scriptSrc = isDev
    ? "script-src 'self' 'unsafe-inline' 'unsafe-eval'"
    : "script-src 'self' 'unsafe-inline'";

  const connectOrigins = new Set<string>(["'self'"]);
  const apiOrigin = extractOrigin(process.env.NEXT_PUBLIC_API_URL);
  const wsOrigin = extractOrigin(process.env.NEXT_PUBLIC_WS_URL);
  for (const origin of [apiOrigin, wsOrigin]) {
    if (!origin) continue;
    connectOrigins.add(origin);
    if (origin.startsWith("https://")) {
      connectOrigins.add(`wss://${origin.slice("https://".length)}`);
    } else if (origin.startsWith("http://")) {
      connectOrigins.add(`ws://${origin.slice("http://".length)}`);
    } else if (origin.startsWith("wss://")) {
      connectOrigins.add(`https://${origin.slice("wss://".length)}`);
    } else if (origin.startsWith("ws://")) {
      connectOrigins.add(`http://${origin.slice("ws://".length)}`);
    }
  }
  if (isDev) {
    connectOrigins.add("http://localhost:*");
    connectOrigins.add("http://127.0.0.1:*");
    connectOrigins.add("ws://localhost:*");
    connectOrigins.add("ws://127.0.0.1:*");
  } else if (!apiOrigin && !wsOrigin) {
    console.warn(
      "[next.config] NEXT_PUBLIC_API_URL and NEXT_PUBLIC_WS_URL are unset in production; CSP connect-src defaults to http://localhost:8080 and ws://localhost:8080."
    );
    connectOrigins.add("http://localhost:8080");
    connectOrigins.add("ws://localhost:8080");
  }

  return [
    "default-src 'self'",
    scriptSrc,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self' data:",
    "object-src 'none'",
    "worker-src 'self' blob:",
    `connect-src ${Array.from(connectOrigins).join(" ")}`,
    "frame-ancestors 'none'",
    "base-uri 'self'",
    "form-action 'self'",
  ].join("; ");
}

const nextConfig: NextConfig = {
  output: "standalone",
  poweredByHeader: false,
  reactStrictMode: true,
  images: {
    unoptimized: true,
  },
  async headers() {
    const securityHeaders = [
      { key: "X-Content-Type-Options", value: "nosniff" },
      { key: "X-Frame-Options", value: "DENY" },
      { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
      { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
      {
        key: "Content-Security-Policy",
        value: buildContentSecurityPolicy(),
      },
    ];
    if (process.env.NODE_ENV === "production") {
      securityHeaders.push({
        key: "Strict-Transport-Security",
        value: "max-age=63072000; includeSubDomains",
      });
    }
    return [
      {
        source: "/(.*)",
        headers: securityHeaders,
      },
    ];
  },
};

export default nextConfig;
