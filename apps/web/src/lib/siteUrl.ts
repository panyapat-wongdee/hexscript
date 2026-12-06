const DEFAULT_SITE_URL = "https://hexscript.vercel.app";

export function resolveSiteUrl(raw = process.env.NEXT_PUBLIC_SITE_URL): URL {
  const trimmed = raw?.trim();
  if (!trimmed) {
    return new URL(DEFAULT_SITE_URL);
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return new URL(DEFAULT_SITE_URL);
    }
    return parsed;
  } catch {
    return new URL(DEFAULT_SITE_URL);
  }
}

export function resolveSiteOrigin(raw = process.env.NEXT_PUBLIC_SITE_URL): string {
  return resolveSiteUrl(raw).toString().replace(/\/+$/, "");
}
