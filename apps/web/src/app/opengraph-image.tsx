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
            fontSize: "28px",
            fontWeight: 700,
            letterSpacing: "0.02em",
          }}
        >
          <svg
            width="56"
            height="56"
            viewBox="0 0 256 256"
            fill="none"
          >
            <rect width="256" height="256" rx="48" fill="#0b1120" stroke="#1e293b" strokeWidth="4" />
            <polygon
              points="128,108 145,118 145,138 128,148 111,138 111,118"
              stroke="#14b8a6"
              strokeOpacity="0.28"
              strokeWidth="2.5"
            />
            <line x1="128" y1="42" x2="128" y2="108" stroke="#14b8a6" strokeOpacity="0.28" strokeWidth="2.5" />
            <line x1="128" y1="148" x2="128" y2="214" stroke="#14b8a6" strokeOpacity="0.28" strokeWidth="2.5" />
            <line x1="56" y1="128" x2="72" y2="128" stroke="#14b8a6" strokeOpacity="0.28" strokeWidth="2.5" />
            <line x1="184" y1="128" x2="200" y2="128" stroke="#14b8a6" strokeOpacity="0.28" strokeWidth="2.5" />
            <polyline points="104,56 128,70 152,56" stroke="#14b8a6" strokeOpacity="0.28" strokeWidth="2.5" fill="none" />
            <polyline points="104,200 128,186 152,200" stroke="#14b8a6" strokeOpacity="0.28" strokeWidth="2.5" fill="none" />
            <circle cx="128" cy="70" r="4" fill="#22d3ee" fillOpacity="0.55" />
            <circle cx="128" cy="186" r="4" fill="#10b981" fillOpacity="0.55" />
            <polygon
              points="128,22 220,75 220,181 128,234 36,181 36,75"
              stroke="#22d3ee"
              strokeWidth="12"
              strokeLinejoin="round"
            />
            <polygon
              points="128,38 206,83 206,173 128,218 50,173 50,83"
              stroke="#14b8a6"
              strokeOpacity="0.4"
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
          <div style={{ display: "flex", alignItems: "center" }}>
            <span style={{ color: "#f8fafc", fontWeight: 800 }}>Hex</span>
            <span style={{ color: "#2dd4bf", fontWeight: 800 }}>Script</span>
          </div>
          <span style={{ color: "#475569", fontSize: "22px" }}>•</span>
          <span style={{ color: "#94a3b8", fontSize: "22px", fontWeight: 600 }}>Programmable Hex Strategy</span>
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
