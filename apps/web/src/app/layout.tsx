import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import { resolveSiteUrl } from "@/lib/siteUrl";
import "./globals.css";

export const viewport: Viewport = {
  themeColor: "#090d14",
};

export const metadata: Metadata = {
  metadataBase: resolveSiteUrl(),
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
    siteName: "HexScript",
    url: "/",
    title: "HexScript — Programmable Hexagonal Strategy",
    description:
      "Write HexScript construction plans, duel AI or 2P opponents under Fog of War, solve 10 tactical puzzles, and review match replays.",
    type: "website",
  },
  twitter: {
    card: "summary_large_image",
    title: "HexScript",
    description:
      "Turn-based hexagonal strategy game driven by live construction-plan scripting.",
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
