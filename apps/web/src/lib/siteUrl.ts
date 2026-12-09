const DEFAULT_SITE_URL = "https://hexscript.vercel.app";

function parseSiteCandidate(
  raw: string | undefined,
  allowImplicitHttps: boolean
): URL | null {
  const trimmed = raw?.trim();
  if (!trimmed) {
    return null;
  }
  const hasScheme = /^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(trimmed);
  const candidate =
    !hasScheme && allowImplicitHttps ? `https://${trimmed}` : trimmed;
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function resolveSiteUrl(raw?: string): URL {
  if (raw !== undefined) {
    return parseSiteCandidate(raw, false) ?? new URL(DEFAULT_SITE_URL);
  }
  return (
    parseSiteCandidate(process.env.NEXT_PUBLIC_SITE_URL, false) ??
    parseSiteCandidate(process.env.VERCEL_PROJECT_PRODUCTION_URL, true) ??
    parseSiteCandidate(process.env.VERCEL_URL, true) ??
    new URL(DEFAULT_SITE_URL)
  );
}

export function resolveSiteOrigin(raw?: string): string {
  return resolveSiteUrl(raw).toString().replace(/\/+$/, "");
}
