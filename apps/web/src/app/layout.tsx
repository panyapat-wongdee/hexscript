import type { Metadata, Viewport } from "next";
import { Inter, JetBrains_Mono } from "next/font/google";
import type { ReactNode } from "react";
import { resolveSiteUrl } from "@/lib/siteUrl";
import "./globals.css";

const inter = Inter({
  subsets: ["latin"],
  variable: "--font-sans-loaded",
  display: "swap",
});

const jetbrainsMono = JetBrains_Mono({
  subsets: ["latin"],
  variable: "--font-mono-loaded",
  display: "swap",
});

export const viewport: Viewport = {
  themeColor: "#090d14",
};

export const metadata: Metadata = {
  metadataBase: resolveSiteUrl(),
  applicationName: "HexScript",
  title: {
    default: "HexScript",
    template: "%s | HexScript",
  },
  description:
    "Turn-based hexagonal strategy game driven by live construction-plan scripting.",
  keywords: [
    "HexScript",
    "hexagonal strategy game",
    "programming game",
    "coding game",
    "custom DSL",
    "Fog of War",
    "Monaco Editor",
    "WebSocket",
  ],
  category: "game",
  icons: {
    icon: [
      { url: "/icon.svg", type: "image/svg+xml" },
      { url: "/favicon.ico", sizes: "any" },
      { url: "/icon-192.png", type: "image/png", sizes: "192x192" },
    ],
    apple: [{ url: "/apple-icon.png", sizes: "180x180", type: "image/png" }],
  },
  openGraph: {
    siteName: "HexScript",
    locale: "en_US",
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
    <html
      lang="en"
      className={`dark ${inter.variable} ${jetbrainsMono.variable}`}
    >
      <body className="min-h-dvh bg-background text-foreground">
        <a
          href="#main-content"
          className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[100] focus:rounded-md focus:border focus:border-primary focus:bg-card focus:px-4 focus:py-2 focus:text-sm focus:font-semibold focus:text-foreground focus:shadow-lg focus:outline-none focus:ring-2 focus:ring-ring"
        >
          Skip to main content
        </a>
        {children}
      </body>
    </html>
  );
}
