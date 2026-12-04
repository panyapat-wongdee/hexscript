import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import "./globals.css";

const SITE_URL = process.env.NEXT_PUBLIC_SITE_URL || "https://hexscript.vercel.app";

export const viewport: Viewport = {
  themeColor: "#090d14",
};

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: {
    default: "HexScript",
    template: "%s | HexScript",
  },
  description:
    "Turn-based hexagonal strategy game driven by live construction-plan scripting.",
  icons: {
    icon: "/logo.png",
    apple: "/logo.png",
  },
  openGraph: {
    title: "HexScript — Programmable Hexagonal Strategy",
    description:
      "Write HexScript construction plans, duel AI or 2P opponents under Fog of War, solve 10 tactical puzzles, and review match replays.",
    type: "website",
    images: [{ url: "/logo.png", width: 256, height: 256, alt: "HexScript logo" }],
  },
  twitter: {
    card: "summary",
    title: "HexScript",
    description:
      "Turn-based hexagonal strategy game driven by live construction-plan scripting.",
    images: ["/logo.png"],
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: ReactNode;
}>) {
  return (
    <html lang="en" className="dark">
      <body className="min-h-screen bg-background text-foreground">
        {children}
      </body>
    </html>
  );
}
