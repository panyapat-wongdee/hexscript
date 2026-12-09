export interface RuntimeEnv {
  apiUrl: string;
  wsUrl: string;
}

const DEFAULT_API_URL = "http://localhost:8080";
const DEFAULT_WS_URL = "ws://localhost:8080/ws";

function stripTrailingSlashes(url: string): string {
  return url.replace(/\/+$/, "");
}

function deriveWsUrlFromApiUrl(apiUrl: string): string | null {
  try {
    const parsed = new URL(apiUrl);
    const wsProtocol =
      parsed.protocol === "https:"
        ? "wss:"
        : parsed.protocol === "http:"
          ? "ws:"
          : null;
    if (!wsProtocol) {
      return null;
    }
    const cleanPath = parsed.pathname.replace(/\/+$/, "");
    const wsPath = cleanPath.endsWith("/ws") ? cleanPath : `${cleanPath}/ws`;
    return `${wsProtocol}//${parsed.host}${wsPath}`;
  } catch {
    return null;
  }
}

/**
 * Resolves public backend HTTP and WebSocket endpoints.
 * When NEXT_PUBLIC_WS_URL is unset but NEXT_PUBLIC_API_URL is configured,
 * derives the matching ws:// or wss:// /ws endpoint automatically.
 */
export function getRuntimeEnv(): RuntimeEnv {
  const rawApi = process.env.NEXT_PUBLIC_API_URL?.trim();
  const rawWs = process.env.NEXT_PUBLIC_WS_URL?.trim();

  const apiUrl = rawApi ? stripTrailingSlashes(rawApi) : DEFAULT_API_URL;
  const wsUrl = rawWs
    ? stripTrailingSlashes(rawWs)
    : rawApi
      ? (deriveWsUrlFromApiUrl(apiUrl) ?? DEFAULT_WS_URL)
      : DEFAULT_WS_URL;

  return {
    apiUrl,
    wsUrl,
  };
}
