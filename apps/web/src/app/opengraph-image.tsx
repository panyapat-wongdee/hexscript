import { ImageResponse } from "next/og";

export const alt = "HexScript — Programmable Hexagonal Strategy";
export const size = {
  width: 1200,
  height: 630,
};
export const contentType = "image/png";

export default function OpenGraphImage() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          padding: "64px 72px",
          background:
            "radial-gradient(circle at 80% 20%, rgba(45, 212, 191, 0.22), transparent 45%), linear-gradient(135deg, #090d14 0%, #0f172a 100%)",
          color: "#f8fafc",
          fontFamily: "sans-serif",
        }}
      >
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: "18px",
            fontSize: "24px",
            fontWeight: 600,
            color: "#2dd4bf",
            letterSpacing: "0.08em",
            textTransform: "uppercase",
          }}
        >
          <svg
            width="52"
            height="52"
            viewBox="0 0 256 256"
            fill="none"
          >
            <rect width="256" height="256" rx="48" fill="#0b1120" />
            <polygon
              points="128,22 220,75 220,181 128,234 36,181 36,75"
              stroke="#22d3ee"
              strokeWidth="12"
              strokeLinejoin="round"
            />
            <polygon
              points="128,40 204,84 204,172 128,216 52,172 52,84"
              stroke="#14b8a6"
              strokeOpacity="0.45"
              strokeWidth="3"
              strokeLinejoin="round"
            />
            <path
              d="M116 86 L72 128 L116 170"
              stroke="#2dd4bf"
              strokeWidth="18"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <path
              d="M140 86 L184 128 L140 170"
              stroke="#10b981"
              strokeWidth="18"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
          <span>HexScript</span>
          <span style={{ color: "#475569" }}>•</span>
          <span style={{ color: "#94a3b8" }}>Programmable Hex Strategy</span>
        </div>

        <div style={{ display: "flex", flexDirection: "column", gap: "20px" }}>
          <div
            style={{
              fontSize: "68px",
              fontWeight: 800,
              lineHeight: 1.08,
              letterSpacing: "-0.02em",
            }}
          >
            Programmable Hexagonal Strategy
          </div>
          <div
            style={{
              fontSize: "28px",
              lineHeight: 1.4,
              color: "#cbd5e1",
              maxWidth: "960px",
            }}
          >
            Write live construction-plan scripts, duel AI or 2P rivals under Fog of War, solve 10 tactical puzzles, and share match replays.
          </div>
        </div>

        <div
          style={{
            display: "flex",
            gap: "24px",
            fontSize: "22px",
            color: "#94a3b8",
          }}
        >
          <span>1P vs Bot</span>
          <span>•</span>
          <span>2P Online STOMP</span>
          <span>•</span>
          <span>10 Offline Puzzles</span>
          <span>•</span>
          <span>Replay Theater</span>
        </div>
      </div>
    ),
    {
      ...size,
    }
  );
}
