export interface RuntimeEnv {
  apiUrl: string;
  wsUrl: string;
}

const DEFAULT_API_URL = "http://localhost:8080";
const DEFAULT_WS_URL = "ws://localhost:8080/ws";

function resolveEnvValue(value: string | undefined, fallback: string): string {
  const trimmed = value?.trim();
  return trimmed ? trimmed : fallback;
}

/**
 * Resolves public backend HTTP and WebSocket endpoints with local dev defaults.
 */
export function getRuntimeEnv(): RuntimeEnv {
  return {
    apiUrl: resolveEnvValue(process.env.NEXT_PUBLIC_API_URL, DEFAULT_API_URL),
    wsUrl: resolveEnvValue(process.env.NEXT_PUBLIC_WS_URL, DEFAULT_WS_URL),
  };
}
