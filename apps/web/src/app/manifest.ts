import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/",
    name: "HexScript — Programmable Hexagonal Strategy",
    short_name: "HexScript",
    description:
      "Turn-based hexagonal strategy game driven by live construction-plan scripting.",
    start_url: "/",
    display: "standalone",
    background_color: "#090d14",
    theme_color: "#090d14",
    categories: ["games", "education"],
    icons: [
      {
        src: "/icon.svg",
        sizes: "any",
        type: "image/svg+xml",
      },
      {
        src: "/icon-192.png",
        sizes: "192x192",
        type: "image/png",
      },
      {
        src: "/icon-512.png",
        sizes: "512x512",
        type: "image/png",
      },
      {
        src: "/icon-512-maskable.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "maskable",
      },
    ],
  };
}
