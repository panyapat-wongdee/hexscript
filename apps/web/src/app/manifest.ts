import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "HexScript — Programmable Hexagonal Strategy",
    short_name: "HexScript",
    description:
      "Turn-based hexagonal strategy game driven by live construction-plan scripting.",
    start_url: "/",
    display: "standalone",
    background_color: "#090d14",
    theme_color: "#090d14",
    icons: [
      {
        src: "/logo.png",
        sizes: "256x256",
        type: "image/png",
      },
    ],
  };
}
