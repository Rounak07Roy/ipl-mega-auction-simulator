import { ImageResponse } from "next/og";

export const runtime = "edge";
export const alt = "IPL Mega Auction Simulator — Multiplayer Cricket Auction Game";
export const size = { width: 1200, height: 630 };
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
          padding: "56px 64px",
          background:
            "radial-gradient(circle at 80% 20%, #1e3a8a 0%, #091024 45%, #040712 100%)",
          color: "#f8fafc",
          fontFamily: "sans-serif",
          border: "6px solid rgba(245, 185, 66, 0.55)",
        }}
      >
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
          }}
        >
          <div
            style={{
              display: "flex",
              alignItems: "center",
              gap: "12px",
              padding: "10px 22px",
              borderRadius: "999px",
              background: "rgba(245, 185, 66, 0.16)",
              border: "2px solid rgba(245, 185, 66, 0.5)",
              color: "#fcd34d",
              fontSize: 22,
              fontWeight: 800,
              letterSpacing: "2px",
            }}
          >
            LIVE MULTIPLAYER + SMART AI
          </div>
          <div
            style={{
              fontSize: 22,
              fontWeight: 700,
              color: "#38bdf8",
            }}
          >
            TATA IPL 2027 POOL
          </div>
        </div>

        <div style={{ display: "flex", flexDirection: "column", gap: "18px" }}>
          <div
            style={{
              fontSize: 74,
              fontWeight: 900,
              lineHeight: 1.05,
              letterSpacing: "-2px",
              color: "#ffffff",
            }}
          >
            IPL Mega Auction{" "}
            <span style={{ color: "#f5b942" }}>Simulator</span>
          </div>
          <div
            style={{
              fontSize: 28,
              color: "#cbd5e1",
              maxWidth: "960px",
              lineHeight: 1.35,
            }}
          >
            Bid live with friends across all 10 IPL franchises with RTM cards,
            Impact Players, 1v1 T20 matches &amp; full tournament simulation.
          </div>
        </div>

        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            borderTop: "1px solid rgba(255,255,255,0.15)",
            paddingTop: "24px",
            fontSize: 22,
            color: "#94a3b8",
          }}
        >
          <div style={{ display: "flex", gap: "28px" }}>
            <span style={{ color: "#34d399", fontWeight: 700 }}>
              10 Franchises
            </span>
            <span style={{ color: "#fcd34d", fontWeight: 700 }}>
              231 IPL Stars
            </span>
            <span style={{ color: "#38bdf8", fontWeight: 700 }}>
              Free Browser Game
            </span>
          </div>
          <div>Developed by Rounak</div>
        </div>
      </div>
    ),
    { ...size }
  );
}
